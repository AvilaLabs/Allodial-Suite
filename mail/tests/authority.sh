#!/bin/sh
# Makes an authority for the tests in the folder $1, if there is none yet, with certificates for localhost: a good one, one that
# has run out, one for another name, and one that nobody signed.
set -e
mkdir -p "$1"; cd "$1"
[ -f done ] && exit 0
key() { openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$1.key" 2>/dev/null; }
key ca
openssl req -x509 -new -key ca.key -subj "/CN=Allodial Mail test only" -days 3650 -addext "keyUsage=critical,keyCertSign" -out ca.pem
openssl x509 -in ca.pem -outform DER -out ca.der
leaf() { # name, host, further options
    key "$1"; n=$1; h=$2; shift 2
    printf 'subjectAltName=DNS:%s\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' "$h" > "$n.ext"
    openssl req -new -key "$n.key" -subj "/CN=$h" -out "$n.csr"
    openssl x509 -req -in "$n.csr" -CA ca.pem -CAkey ca.key -CAcreateserial -extfile "$n.ext" -out "$n.pem" "$@" 2>/dev/null
}
leaf good localhost -days 3650
leaf old localhost -not_before 20200101000000Z -not_after 20210101000000Z
leaf other elsewhere.example -days 3650
key self
openssl req -x509 -new -key self.key -subj "/CN=localhost" -days 3650 -addext "subjectAltName=DNS:localhost" -out self.pem
touch done
