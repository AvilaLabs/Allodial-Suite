"""Vectors for core/src/slhdsa.rs, as one line each: what to do, what has to come out, and the values in hex. A "-" is in front of each value, since
it can be empty.

    python3 core/tests/slhdsa.py FOLDER OUT      all of NIST's for SLH-DSA-SHA2-128f, and some that OpenSSL 3.5 signs
    python3 core/tests/slhdsa.py FOLDER          only the few for core/tests/slhdsa.txt, on the screen

The folder has keyGen.json, sigGen.json and sigVer.json, the internalProjection.json of SLH-DSA-*-FIPS205 in github.com/usnistgov/ACVP-Server. They are read
with the pure form and the internal one, as Allodial has no use for hashing first."""
import hashlib, json, os, subprocess, sys, tempfile

folder, out = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None)
SET = "SLH-DSA-SHA2-128f"
line = lambda *a: " ".join([a[0]] + [x if x in ("yes", "no") else "-" + x.lower() for x in a[1:]])


def groups(name):
    with open(os.path.join(folder, name + ".json")) as f:
        for g in json.load(f)["testGroups"]:
            if g["parameterSet"] == SET and g.get("preHash", "pure") in ("pure", "none"):
                for t in g["tests"]:
                    # What stands in front of the message: 0, and the context with its length
                    pure = g.get("preHash") == "pure"
                    yield t, "00%02x%s" % (len(t["context"]) // 2, t["context"]) if pure else ""


def sign(t, front, short):
    sk, sig = t["sk"], t["signature"]
    want = hashlib.sha256(bytes.fromhex(sig)).hexdigest() if short else sig
    return line("sign", sk[:32], sk[32:64], sk[64:96], t.get("additionalRandomness", sk[64:96]), front, t["message"], want)


made = [line("public", t["skSeed"], t["skPrf"], t["pkSeed"], t["pk"]) for t, _ in groups("keyGen")]
signs = sorted(groups("sigGen"), key=lambda x: len(x[0]["message"]))
if not out:
    print("# From NIST's vectors for FIPS 205, github.com/usnistgov/ACVP-Server at", open(os.path.join(folder, "COMMIT")).read().strip())
    print("# Made by core/tests/slhdsa.py. Of each signature only the SHA-256 is here.")
    print("\n".join(made + [sign(t, front, True) for t, front in signs[:6]]))
    sys.exit()

checks = [line("verify", "yes" if t["testPassed"] else "no", t["pk"], front, t["message"], t["signature"]) for t, front in groups("sigVer")]
everything = made + [sign(t, front, False) for t, front in signs] + checks

# OpenSSL signs with keys of its own, with an empty context as Allodial does.
theirs = 0
with tempfile.TemporaryDirectory() as d:
    run = lambda *a: subprocess.run(["openssl", *a], check=True, capture_output=True, cwd=d).stdout
    for n in range(8):
        message = hashlib.sha256(b"message %d" % n).digest() if n % 2 == 0 else b"x" * n * 500
        open(d + "/m", "wb").write(message)
        run("genpkey", "-algorithm", SET, "-out", "k.pem")
        run("pkeyutl", "-sign", "-rawin", "-inkey", "k.pem", "-in", "m", "-out", "s", *(["-pkeyopt", "deterministic:1"] if n < 4 else []))
        sk, sig = run("pkey", "-in", "k.pem", "-outform", "DER")[-64:].hex(), open(d + "/s", "rb").read()
        everything.append(line("public", sk[:32], sk[32:64], sk[64:96], sk[64:]))
        everything.append(line("verify", "yes", sk[64:], "0000", message.hex(), sig.hex()))
        everything.append(line("verify", "no", sk[64:], "0000", message.hex(), (sig[:900] + bytes([sig[900] ^ 1]) + sig[901:]).hex()))
        if n < 4:
            everything.append(line("sign", sk[:32], sk[32:64], sk[64:96], sk[64:96], "0000", message.hex(), sig.hex()))
        theirs += 1
with open(out, "w") as f:
    f.write("\n".join(everything) + "\n")
print(f"{len(made)} keys, {len(signs)} to sign and {len(checks)} to check from NIST, {theirs} keys of OpenSSL, {len(everything)} lines")
