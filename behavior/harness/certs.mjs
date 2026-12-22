// The run's own certificate authority, and the one certificate the fake
// Slack serves under it. Node's standard library signs no certificate, so
// the macOS openssl makes them. The authority's key never leaves the
// run's folder on the Mac and goes with it; nothing on the Mac trusts it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const openssl = (args, cwd) => execFileSync('/usr/bin/openssl', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

// makeCerts makes an authority and a certificate for names under it, in
// dir, and answers { ca, key, cert } as PEM text.
export function makeCerts(dir, run, names) {
  fs.mkdirSync(dir, { recursive: true });
  const config = (file, commonName) =>
    fs.writeFileSync(path.join(dir, file), [
      '[req]', 'distinguished_name = dn', 'prompt = no', '[dn]', `CN = ${commonName}`,
      '[ca]', 'basicConstraints = critical, CA:TRUE, pathlen:0', 'keyUsage = critical, keyCertSign', 'subjectKeyIdentifier = hash',
      '[leaf]', 'basicConstraints = critical, CA:FALSE', 'keyUsage = critical, digitalSignature', 'extendedKeyUsage = serverAuth',
      `subjectAltName = ${names.map((n) => `DNS:${n}`).join(', ')}`, '',
    ].join('\n'));
  config('ca.cnf', `slk-behavior-${run} test authority`);
  config('leaf.cnf', `slk-behavior-${run} fake Slack`);
  openssl(['ecparam', '-genkey', '-name', 'prime256v1', '-noout', '-out', 'ca.key'], dir);
  openssl(['req', '-x509', '-new', '-key', 'ca.key', '-sha256', '-days', '2', '-config', 'ca.cnf', '-extensions', 'ca', '-out', 'ca.pem'], dir);
  openssl(['ecparam', '-genkey', '-name', 'prime256v1', '-noout', '-out', 'leaf.key'], dir);
  openssl(['req', '-new', '-key', 'leaf.key', '-config', 'leaf.cnf', '-out', 'leaf.csr'], dir);
  openssl(['x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-sha256', '-days', '2', '-extfile', 'leaf.cnf', '-extensions', 'leaf', '-out', 'leaf.pem'], dir);
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  return { ca: read('ca.pem'), key: read('leaf.key'), cert: read('leaf.pem') };
}
