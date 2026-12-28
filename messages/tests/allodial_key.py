"""Holds the keys and signatures of this crate against the Python of the Allodial Key repository.

  cargo test -p suite-messages --lib cases_for_allodial_key -- --ignored --nocapture |
      python3 -B messages/tests/allodial_key.py PATH/TO/allodial-key/firmware/host
"""
import sys

sys.path.insert(0, sys.argv[1])
from authority import keys, message  # noqa: E402

n = 0
for line in sys.stdin:
    if not line.startswith('X|'):
        continue
    words, wallet, context, text, *rest = line.rstrip('\n').split('|')[1:]
    owner, signed, generation, everyday, replaced, chain, watch = rest
    seed, wallet, generation = keys.bip39_seed(words), int(wallet), int(generation)
    owner, signed, everyday, replaced = map(bytes.fromhex, (owner, signed, everyday, replaced))
    assert keys.owner_pubkey(seed, wallet, context) == owner
    assert keys.owner_pubkey_from_watchonly(bytes.fromhex(chain), bytes.fromhex(watch), context) == owner
    assert keys.everyday_pubkey(seed, wallet, generation, context) == everyday
    assert message.verify(owner, context, text, signed)
    assert not message.verify(owner, context, text + 'x', signed)
    assert message.verify_replace(owner, context, generation, everyday, replaced)
    n += 1
print(n, 'cases fit')
sys.exit(n == 0)
