# Air-Gap, Enterprise Security, and Networking Field Guide

A practical guide to deploying software into restricted networks, passing CISO reviews, and surviving zero-internet customer environments.

---

## 1. The Enterprise Network Boundary

Enterprise customers (particularly in finance, healthcare, defense, and critical infrastructure) operate under strict network isolation:

- **Egress-Filtering Firewalls:** Outbound traffic on ports 80 and 443 is blocked by default.
- **TLS-Inspecting Proxies:** Outbound HTTPS calls are intercepted by corporate appliances (e.g. Zscaler, BlueCoat) that terminate TLS, inspect payloads, and re-encrypt using a corporate internal Certificate Authority (CA).
- **Bastion Hosts / Jump Boxes:** No direct SSH or VPN access into worker nodes; access requires authenticating through a hardened jump host with session recording and multi-factor authentication.
- **Air-Gapped Enclaves:** True disconnected environments with physical hardware isolation and zero outbound network routes.

---

## 2. Surviving TLS Inspection and Private CAs

The most common failure on Day One of an enterprise deployment is:

```text
certificate verify failed: self-signed certificate in certificate chain
```

### Why it Happens

Managed enterprise laptops automatically receive corporate root certificates via Microsoft Active Directory or MDM profiles. Your fresh Docker container, Python virtualenv, or Kubernetes pod uses standard public Mozilla CA bundles and does not know about the customer's private inspection CA.

### The Fix (Never Disable Verification)

Never set `verify=False` or `NODE_TLS_REJECT_UNAUTHORIZED=0` on client infrastructure. It destroys client trust and violates compliance contracts.

1. Obtain the customer's corporate root CA certificate file (`corp-root-ca.crt`).
2. Mount or inject the certificate into your runtime environment:

```bash
# Debian / Ubuntu base containers
cp corp-root-ca.crt /usr/local/share/ca-certificates/corp-root-ca.crt
update-ca-certificates

# RHEL / CentOS / UBI containers
cp corp-root-ca.crt /etc/pki/ca-trust/source/anchors/
update-ca-trust

# Python requests / httpx: Debian / Ubuntu
export REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt
export SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt

# Python requests / httpx: RHEL / CentOS / UBI
export REQUESTS_CA_BUNDLE=/etc/pki/tls/certs/ca-bundle.crt
export SSL_CERT_FILE=/etc/pki/tls/certs/ca-bundle.crt
```

---

## 3. Air-Gapped Software Delivery

In true air-gapped environments, you cannot run `npm install`, `pip install`, `docker pull`, or `helm install`. Everything must arrive on verified offline media.

### Step-by-Step Offline Packaging

- **1. Container Images:** Export all required container images into an archive:

```bash
# Save images into an archive
docker save -o deployment-bundle-v1.0.tar \
  mycompany/fde-app:v1.0 \
  postgres:18-alpine \
  redis:8-alpine

# In the air-gapped enclave: load the images, then tag and push them to the local registry
docker load -i deployment-bundle-v1.0.tar
```

- **2. Cryptographic Signing (Cosign):** Sign images and generate signatures and Software Bills of Materials (SBOMs) before transferring media:

```bash
# Connected side: sign the pushed image by digest, then save it with its signature
cosign sign --key cosign.key registry.example.com/fde-app@sha256:<digest>
cosign save --dir ./signed-image registry.example.com/fde-app@sha256:<digest>
syft registry.example.com/fde-app@sha256:<digest> -o spdx-json > fde-app-sbom.json

# Enclave side: verify with no network access
cosign verify --key cosign.pub --trusted-root ./trusted_root.json --local-image ./signed-image
```

`docker save` does not carry cosign signatures, so use `cosign save` for anything you need to verify inside. Transfer `cosign.pub` and Sigstore's `trusted_root.json` with the bundle, because cosign otherwise tries to fetch the trust root over the network. By default, signing also records an entry in Sigstore's public transparency log; check that the customer accepts this. Chainguard's [air-gapped verification guide](https://www.chainguard.dev/docs/open-source/sigstore/cosign/verifying-in-air-gapped-environments) covers the details. Rehearse the whole flow offline before the site visit.

- **3. Python Wheelhouse / NPM Cache:** Pre-bundle all language dependencies:

```bash
# Generate offline wheels
pip wheel -r requirements.txt -w ./wheelhouse

# Offline installation inside enclave
pip install --no-index --find-links=./wheelhouse -r requirements.txt
```

- **4. Offline Kubernetes (k3s):** For single-node or edge clusters, follow the [k3s air-gap install](https://docs.k3s.io/installation/airgap). The binary and the images archive must come from the same release:

```bash
sudo mkdir -p /var/lib/rancher/k3s/agent/images/
sudo cp k3s-airgap-images-amd64.tar.zst /var/lib/rancher/k3s/agent/images/
sudo install -m 755 k3s /usr/local/bin/k3s
INSTALL_K3S_SKIP_DOWNLOAD=true ./install.sh
```

---

## 4. Enterprise Identity: SAML 2.0 vs OIDC

| Feature | SAML 2.0 | OpenID Connect (OIDC) |
| --- | --- | --- |
| **Data Format** | XML with XML-DSig | JSON (JWT / JWS) |
| **Typical Customer** | Government, defense, legacy Fortune 500 | Modern cloud enterprises, startups |
| **Common Providers** | PingFederate, AD FS, Shibboleth | Okta, Microsoft Entra ID (formerly Azure AD), Auth0 |
| **FDE Recommendation** | Use battle-tested SAML libraries; watch XML entity expansion vulnerabilities | Use Authorization Code Flow with PKCE; validate `iss`, `aud`, and `exp` claims |

### Implementing Row-Level Security (RLS) via IdP Claims

Do not rely on the client frontend to filter sensitive geographic or departmental rows. Enforce security in the database tier:

```sql
-- Enable RLS, including for the table owner
ALTER TABLE patient_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_records FORCE ROW LEVEL SECURITY;

-- Create policy that inspects user claims injected by API backend
CREATE POLICY regional_isolation_policy ON patient_records
FOR ALL
USING (
  assigned_facility_id = NULLIF(current_setting('app.current_user_facility_id', true), '')::uuid
);
```

- Use a separate application role that does not own the tables. Superusers and roles with `BYPASSRLS` bypass policies even with `FORCE ROW LEVEL SECURITY`.
- In each transaction, the trusted API backend should set the validated facility UUID from verified IdP claims with `SET LOCAL` before querying (or bind it as a parameter to `SELECT set_config('app.current_user_facility_id', $1, true)`). Do not set it for the entire session on a pooled connection. If the setting is missing or empty, the policy returns no rows instead of raising an invalid UUID error.

---

## 5. Security & Compliance Quick Reference

- **SOC 2 Type II:** Requires evidence of least-privilege access, immutable audit logging of data mutations, and formal change-management procedures.
- **HIPAA (Health Insurance Portability and Accountability Act):** Requires a signed Business Associate Agreement (BAA) with all cloud and AI vendors; encryption in transit and at rest, which customers expect even though the current Security Rule lists it as "addressable" (a [proposed update](https://www.federalregister.gov/documents/2025/01/06/2024-30983/hipaa-security-rule-to-strengthen-the-cybersecurity-of-electronic-protected-health-information) would make encryption and MFA mandatory, but it was not final as of December 2026); removal of the 18 Safe Harbor identifiers if you rely on that method to de-identify data.
- **FedRAMP:** The US government's security program for cloud services used by federal agencies. It requires ongoing monitoring and fixing vulnerabilities within set deadlines. The [Consolidated Rules for 2026](https://www.fedramp.gov/2026-06-25-propelling-change-fedramp-launches-consolidated-rules-for-2026/) become mandatory on January 1, 2027; see the [compliance table](./BUSINESS_ACUMEN_AND_DOMAINS.md#5-compliance-acronyms-and-what-they-change).
