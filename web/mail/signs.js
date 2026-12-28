// Plain signs that a sender may not be who the name says. They only ever warn, since nothing in a mail proves that somebody is real.
'use strict';

Mail.signs = (() => {
  const TWO = /^(co|com|org|net|ac|gov|edu|or|ne|go)$/;
  /** Who a server belongs to, as mail.shop.co.uk belongs to shop.co.uk. */
  const owner = (host) => { const l = host.toLowerCase().split('.').filter(Boolean); return l.slice(l.length > 2 && l.at(-1).length === 2 && TWO.test(l.at(-2)) ? -3 : -2).join('.'); };
  const domain = (a) => a.slice(a.lastIndexOf('@') + 1).toLowerCase(), flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  /** `known(name)` gives the addresses that somebody of this name writes from, `mine` are the own addresses and `myName` the own name. */
  return Object.assign(function signs(about, { known = () => [], mine = [], myName = '' } = {}) {
    const [address = '', name = ''] = about.f?.[0] || [], out = [], from = domain(address), own = mine.some((m) => m.toLowerCase() === address.toLowerCase());
    if (!address) return [{ kind: 'nobody', say: 'This mail doesn’t say who it is from.' }];
    const said = /[^\s<>"'(),;:]+@[^\s<>"'(),;:]+\.[a-z]{2,}/i.exec(name)?.[0], site = /(?:^|[\s(“"'])((?:[a-z0-9-]+\.)+(?:com|org|net|de|io|co\.uk|gov|edu|eu))\b/i.exec(name)?.[1];
    if (said && said.toLowerCase() !== address.toLowerCase()) out.push({ kind: 'name', say: `The name says ${said}, but the mail is from ${address}.` });
    else if (site && owner(site) !== owner(from)) out.push({ kind: 'name', say: `The name says ${site}, but the mail is from ${address}.` });
    const n = flat(name);
    if (!own && n) {
      if (myName && n === flat(myName) && n.includes(' ')) out.push({ kind: 'you', say: `It has your name, but it is from ${address}.` });
      else {
        const others = known(n).filter((a) => a.toLowerCase() !== address.toLowerCase());
        if (n.includes(' ') && others.length && !known(n).some((a) => a.toLowerCase() === address.toLowerCase()) && !others.some((a) => owner(domain(a)) === owner(from))) out.push({ kind: 'known', say: `You know ${name} from another address, ${others[0]}. This one is from ${address}.` });
      }
    }
    if (from.split('.').some((l) => l.startsWith('xn--')) || /[^\x00-\x7f]/.test(from)) out.push({ kind: 'letters', say: `The address has letters that can look like others. Written out it is ${from}.` });
    const back = about.y?.[0]?.[0];
    if (back && owner(domain(back)) !== owner(from) && !about.l) out.push({ kind: 'reply', say: `An answer would go to ${back}, and not to ${address}.` });
    if (about.x) out.push({ kind: 'failed', say: `Your provider couldn’t confirm that this is really from ${from}.` });
    return out;
  }, { owner, domain, flat });
})();
