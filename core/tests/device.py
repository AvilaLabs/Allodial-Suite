"""Works out the examples in core/src/device.rs a second time, from docs/STORAGE.md alone and without any code of the suite.

    python3 core/tests/device.py

The curve and ChaCha20-Poly1305 are written out here, and hashlib has the rest. It compares what it gets with the hex in device.rs."""

import hashlib
import pathlib
import re

P = 2**256 - 2**32 - 977
G = (0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798,
     0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8)


def add(a, b):
    if a is None or b is None:
        return a or b
    if a[0] == b[0] and a[1] != b[1]:
        return None
    m = 3 * a[0] ** 2 * pow(2 * a[1], -1, P) if a == b else (b[1] - a[1]) * pow(b[0] - a[0], -1, P)
    x = (m * m - a[0] - b[0]) % P
    return x, (m * (a[0] - x) - a[1]) % P


def times(n, p):
    out = None
    while n:
        if n & 1:
            out = add(out, p)
        p, n = add(p, p), n >> 1
    return out


def ser(p):
    return bytes([2 + p[1] % 2]) + p[0].to_bytes(32, "big")


def sha(b):
    return hashlib.sha256(b).digest()


def th(tag, *parts):
    return sha(sha(tag) * 2 + b"".join(parts))


def chacha(key, count):
    word = lambda b: [int.from_bytes(b[i:i + 4], "little") for i in range(0, len(b), 4)]
    start = word(b"expand 32-byte k") + word(key) + [count, 0, 0, 0]
    s = start[:]
    for _ in range(10):
        for a, b, c, d in ((0, 4, 8, 12), (1, 5, 9, 13), (2, 6, 10, 14), (3, 7, 11, 15),
                           (0, 5, 10, 15), (1, 6, 11, 12), (2, 7, 8, 13), (3, 4, 9, 14)):
            for x, y, z, turn in ((a, b, d, 16), (c, d, b, 12), (a, b, d, 8), (c, d, b, 7)):
                s[x] = (s[x] + s[y]) & 0xFFFFFFFF
                v = s[z] ^ s[x]
                s[z] = (v << turn | v >> (32 - turn)) & 0xFFFFFFFF
    return b"".join(((x + y) & 0xFFFFFFFF).to_bytes(4, "little") for x, y in zip(s, start))


def seal(key, plain):
    stream = b"".join(chacha(key, 1 + i) for i in range(len(plain) // 64 + 1))
    body = bytes(x ^ y for x, y in zip(plain, stream))
    once = chacha(key, 0)
    r, s = int.from_bytes(once[:16], "little") & 0x0FFFFFFC0FFFFFFC0FFFFFFC0FFFFFFF, int.from_bytes(once[16:32], "little")
    text = body + bytes(-len(body) % 16) + (0).to_bytes(8, "little") + len(body).to_bytes(8, "little")
    n = 0
    for i in range(0, len(text), 16):
        n = (n + int.from_bytes(text[i:i + 16] + b"\1", "little")) * r % (2**130 - 5)
    return body + ((n + s) % 2**128).to_bytes(16, "little")


def letters(secret, salt, rounds):
    n = int.from_bytes(hashlib.pbkdf2_hmac("sha512", secret, salt, rounds, 5), "big")
    return "".join("qpzry9x8gf2tvdw0s3jn54khce6mua7l"[n >> 5 * i & 31] for i in range(7, -1, -1))


def example(t, e, number, key, branch, name, rounds):
    T, E = times(t, G), times(e, G)
    shared = times(e, T)
    assert shared == times(t, E)
    one = b"\1" + ser(T)
    under = th(b"allodial-suite/v0/device", sha(ser(shared)), ser(T), ser(E))
    two = b"\1" + ser(E) + seal(under, number.to_bytes(4, "big") + key + branch + name)
    return [one.hex(), letters(one, b"allodial-suite/v0/device-code-1", rounds),
            two.hex(), letters(ser(T) + two, b"allodial-suite/v0/device-code-2", rounds)]


if __name__ == "__main__":
    source = (pathlib.Path(__file__).parent.parent / "src/device.rs").read_text()
    rounds = 1 << int(re.search(r"ROUNDS: u32 = 1 << (\d+)", source)[1])
    five, nine = int.from_bytes(bytes([5] * 32), "big"), int.from_bytes(bytes([9] * 32), "big")
    everyone = [
        example(five, nine, 0, sha(b"a key"),
                (1).to_bytes(4, "big") + sha(b"a branch") + sha(b"its chain"), b"Firefox on Linux", rounds),
        example(int.from_bytes(sha(b"t"), "big"), int.from_bytes(sha(b"e"), "big"), 70000, sha(b"another"), bytes(68), b"", rounds),
    ]
    there = re.sub(r"\\\s+", "", source)
    for one in everyone:
        for x in one:
            print("ok " if f'"{x}"' in there else "BAD", x)
    raise SystemExit(0 if all(f'"{x}"' in there for one in everyone for x in one) else 1)
