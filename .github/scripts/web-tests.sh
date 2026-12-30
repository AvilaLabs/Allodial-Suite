#!/usr/bin/env bash
# web-tests.sh HOW_MANY NAME...    runs tests of web/, that many side by side. A name is a file of web/tests, or `folder/file` under web/.
#
# Prints a line for each test, and for one that fails all of what it said. Fails if one did, after all of them have run.
cd "$(dirname "$0")/../.." || exit 1
n=$1; shift
export out=$(mktemp -d)

one() {
    local name=$1 file s r
    case $name in */*) file=web/$name.mjs ;; *) file=web/tests/$name.mjs ;; esac
    local log=$out/${name//\//-}
    s=$SECONDS
    if timeout 280 node "$file" > "$log" 2>&1; then r=ok; else r=BAD; echo "$name" >> "$out/failed"; fi
    (
        flock 9
        echo "$r $name $((SECONDS - s))s"
        [ $r = ok ] || { echo "::group::$name said"; cat "$log"; echo "::endgroup::"; }
    ) 9> "$out/lock"
}
export -f one

for name in "$@"; do
    case $name in */*) file=web/$name.mjs ;; *) file=web/tests/$name.mjs ;; esac
    [ -f "$file" ] || { echo "there is no $file"; exit 1; }
done
printf '%s\n' "$@" | xargs -P "$n" -I{} bash -c 'one {}'

if [ -s "$out/failed" ]; then
    echo "BAD: $(tr '\n' ' ' < "$out/failed")"
    exit 1
fi
