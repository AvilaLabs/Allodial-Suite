// The page behind the link of an invitation, for whoever doesn't have the app yet. The invitation is behind the #, so the browser keeps it to itself. This page
// reads the name in it, hands the rest to the app, and sends nothing anywhere. Link.java makes these links and reads them.
'use strict';

const $ = (id) => document.getElementById(id);

function show() {
  const link = /^#(allo1[a-z0-9]+(?:\.allohost1[a-z0-9]+)?)(?:\/([^\s/#?]*))?$/i.exec(location.hash);
  if (!link) {
    document.querySelector('h1').textContent = 'This link isn’t complete';
    $('what').textContent = 'Copy the whole link from the message, or ask for a new invitation.';
    $('android').hidden = $('other').hidden = true;
    return;
  }
  let name = '';
  try { name = decodeURIComponent(link[2] || '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim(); } catch { /* then without it */ }
  if (name) document.querySelector('h1').textContent = `${[...name].slice(0, 40).join('')} invited you`;
  const phone = /Android/.test(navigator.userAgent);
  $('android').hidden = !phone;
  $('other').hidden = phone;
  // Android opens this with our app only. Without the app it comes back here.
  const back = `${location.origin}${location.pathname}?missing${location.hash}`;
  $('open').href = `intent://invite/${link[1]}/${link[2] || ''}#Intent;scheme=allodialmessages;package=org.avilalabs.allodialmessages;S.browser_fallback_url=${encodeURIComponent(back)};end`;
  $('missing').hidden = location.search !== '?missing';
}

addEventListener('hashchange', show);
show();
