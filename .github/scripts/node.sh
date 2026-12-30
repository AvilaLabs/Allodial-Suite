# The browser tests talk to the browser over the WebSocket that node has from version 22 on.
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
    newer=$(ls -d /opt/hostedtoolcache/node/2[2-9]*/x64/bin 2>/dev/null | sort -V | tail -1)
    [ -n "$newer" ] || { echo "no node 22 on this runner" >&2; exit 1; }
    echo "$newer" >> "$GITHUB_PATH"
fi
