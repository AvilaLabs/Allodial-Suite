'use strict';
self.onmessage = async ({ data: m }) => {
  if (!m.module) return;
  const names = WebAssembly.Module.imports(m.module).length;
  let connects = 'no';
  try { await fetch('/mail/engine.wasm'); connects = 'yes'; } catch {}
  postMessage({ ready: names, connects });
};
