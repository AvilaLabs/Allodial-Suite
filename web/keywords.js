// The words of a key: writing them down, typing them, and asking for a few of them. On a phone the letters are the page's own, so no other
// keyboard gets to see a word. The list is the one of BIP39, the same as core/src/bip39-english.txt, and web/tests/keywords.mjs compares the two.
'use strict';

const KeyWords = (() => {
  const LIST = 'abandon ability able about above absent absorb abstract absurd abuse access accident account accuse achieve acid acoustic acquire across act action actor actress actual adapt add addict address adjust admit adult advance advice aerobic affair afford afraid again age agent agree ahead aim air airport aisle alarm album alcohol alert alien all alley allow almost alone alpha already also alter always amateur amazing among amount amused analyst anchor ancient anger angle angry animal ankle announce annual another answer antenna antique anxiety any apart apology appear apple approve april arch arctic area arena argue arm armed armor army around arrange arrest arrive arrow art artefact artist artwork ask aspect assault asset assist assume asthma athlete atom attack attend attitude attract auction audit august aunt author auto autumn average avocado avoid awake aware away awesome awful awkward axis baby bachelor bacon badge bag balance balcony ball bamboo banana banner bar barely bargain barrel base basic basket battle beach bean beauty because become beef before begin behave behind believe below belt bench benefit best betray better between beyond bicycle bid bike bind biology bird birth bitter black blade blame blanket blast bleak bless blind blood blossom blouse blue blur blush board boat body boil bomb bone bonus book boost border boring borrow boss bottom bounce box boy bracket brain brand brass brave bread breeze brick bridge brief bright bring brisk broccoli broken bronze broom brother brown brush bubble buddy budget buffalo build bulb bulk bullet bundle bunker burden burger burst bus business busy butter buyer buzz cabbage cabin cable cactus cage cake call calm camera camp can canal cancel candy cannon canoe canvas canyon capable capital captain car carbon card cargo carpet carry cart case cash casino castle casual cat catalog catch category cattle caught cause caution cave ceiling celery cement census century cereal certain chair chalk champion change chaos chapter charge chase chat cheap check cheese chef cherry chest chicken chief child chimney choice choose chronic chuckle chunk churn cigar cinnamon circle citizen city civil claim clap clarify claw clay clean clerk clever click client cliff climb clinic clip clock clog close cloth cloud clown club clump cluster clutch coach coast coconut code coffee coil coin collect color column combine come comfort comic common company concert conduct confirm congress connect consider control convince cook cool copper copy coral core corn correct cost cotton couch country couple course cousin cover coyote crack cradle craft cram crane crash crater crawl crazy cream credit creek crew cricket crime crisp critic crop cross crouch crowd crucial cruel cruise crumble crunch crush cry crystal cube culture cup cupboard curious current curtain curve cushion custom cute cycle dad damage damp dance danger daring dash daughter dawn day deal debate debris decade december decide decline decorate decrease deer defense define defy degree delay deliver demand demise denial dentist deny depart depend deposit depth deputy derive describe desert design desk despair destroy detail detect develop device devote diagram dial diamond diary dice diesel diet differ digital dignity dilemma dinner dinosaur direct dirt disagree discover disease dish dismiss disorder display distance divert divide divorce dizzy doctor document dog doll dolphin domain donate donkey donor door dose double dove draft dragon drama drastic draw dream dress drift drill drink drip drive drop drum dry duck dumb dune during dust dutch duty dwarf dynamic eager eagle early earn earth easily east easy echo ecology economy edge edit educate effort egg eight either elbow elder electric elegant element elephant elevator elite else embark embody embrace emerge emotion employ empower empty enable enact end endless endorse enemy energy enforce engage engine enhance enjoy enlist enough enrich enroll ensure enter entire entry envelope episode equal equip era erase erode erosion error erupt escape essay essence estate eternal ethics evidence evil evoke evolve exact example excess exchange excite exclude excuse execute exercise exhaust exhibit exile exist exit exotic expand expect expire explain expose express extend extra eye eyebrow fabric face faculty fade faint faith fall false fame family famous fan fancy fantasy farm fashion fat fatal father fatigue fault favorite feature february federal fee feed feel female fence festival fetch fever few fiber fiction field figure file film filter final find fine finger finish fire firm first fiscal fish fit fitness fix flag flame flash flat flavor flee flight flip float flock floor flower fluid flush fly foam focus fog foil fold follow food foot force forest forget fork fortune forum forward fossil foster found fox fragile frame frequent fresh friend fringe frog front frost frown frozen fruit fuel fun funny furnace fury future gadget gain galaxy gallery game gap garage garbage garden garlic garment gas gasp gate gather gauge gaze general genius genre gentle genuine gesture ghost giant gift giggle ginger giraffe girl give glad glance glare glass glide glimpse globe gloom glory glove glow glue goat goddess gold good goose gorilla gospel gossip govern gown grab grace grain grant grape grass gravity great green grid grief grit grocery group grow grunt guard guess guide guilt guitar gun gym habit hair half hammer hamster hand happy harbor hard harsh harvest hat have hawk hazard head health heart heavy hedgehog height hello helmet help hen hero hidden high hill hint hip hire history hobby hockey hold hole holiday hollow home honey hood hope horn horror horse hospital host hotel hour hover hub huge human humble humor hundred hungry hunt hurdle hurry hurt husband hybrid ice icon idea identify idle ignore ill illegal illness image imitate immense immune impact impose improve impulse inch include income increase index indicate indoor industry infant inflict inform inhale inherit initial inject injury inmate inner innocent input inquiry insane insect inside inspire install intact interest into invest invite involve iron island isolate issue item ivory jacket jaguar jar jazz jealous jeans jelly jewel job join joke journey joy judge juice jump jungle junior junk just kangaroo keen keep ketchup key kick kid kidney kind kingdom kiss kit kitchen kite kitten kiwi knee knife knock know lab label labor ladder lady lake lamp language laptop large later latin laugh laundry lava law lawn lawsuit layer lazy leader leaf learn leave lecture left leg legal legend leisure lemon lend length lens leopard lesson letter level liar liberty library license life lift light like limb limit link lion liquid list little live lizard load loan lobster local lock logic lonely long loop lottery loud lounge love loyal lucky luggage lumber lunar lunch luxury lyrics machine mad magic magnet maid mail main major make mammal man manage mandate mango mansion manual maple marble march margin marine market marriage mask mass master match material math matrix matter maximum maze meadow mean measure meat mechanic medal media melody melt member memory mention menu mercy merge merit merry mesh message metal method middle midnight milk million mimic mind minimum minor minute miracle mirror misery miss mistake mix mixed mixture mobile model modify mom moment monitor monkey monster month moon moral more morning mosquito mother motion motor mountain mouse move movie much muffin mule multiply muscle museum mushroom music must mutual myself mystery myth naive name napkin narrow nasty nation nature near neck need negative neglect neither nephew nerve nest net network neutral never news next nice night noble noise nominee noodle normal north nose notable note nothing notice novel now nuclear number nurse nut oak obey object oblige obscure observe obtain obvious occur ocean october odor off offer office often oil okay old olive olympic omit once one onion online only open opera opinion oppose option orange orbit orchard order ordinary organ orient original orphan ostrich other outdoor outer output outside oval oven over own owner oxygen oyster ozone pact paddle page pair palace palm panda panel panic panther paper parade parent park parrot party pass patch path patient patrol pattern pause pave payment peace peanut pear peasant pelican pen penalty pencil people pepper perfect permit person pet phone photo phrase physical piano picnic picture piece pig pigeon pill pilot pink pioneer pipe pistol pitch pizza place planet plastic plate play please pledge pluck plug plunge poem poet point polar pole police pond pony pool popular portion position possible post potato pottery poverty powder power practice praise predict prefer prepare present pretty prevent price pride primary print priority prison private prize problem process produce profit program project promote proof property prosper protect proud provide public pudding pull pulp pulse pumpkin punch pupil puppy purchase purity purpose purse push put puzzle pyramid quality quantum quarter question quick quit quiz quote rabbit raccoon race rack radar radio rail rain raise rally ramp ranch random range rapid rare rate rather raven raw razor ready real reason rebel rebuild recall receive recipe record recycle reduce reflect reform refuse region regret regular reject relax release relief rely remain remember remind remove render renew rent reopen repair repeat replace report require rescue resemble resist resource response result retire retreat return reunion reveal review reward rhythm rib ribbon rice rich ride ridge rifle right rigid ring riot ripple risk ritual rival river road roast robot robust rocket romance roof rookie room rose rotate rough round route royal rubber rude rug rule run runway rural sad saddle sadness safe sail salad salmon salon salt salute same sample sand satisfy satoshi sauce sausage save say scale scan scare scatter scene scheme school science scissors scorpion scout scrap screen script scrub sea search season seat second secret section security seed seek segment select sell seminar senior sense sentence series service session settle setup seven shadow shaft shallow share shed shell sheriff shield shift shine ship shiver shock shoe shoot shop short shoulder shove shrimp shrug shuffle shy sibling sick side siege sight sign silent silk silly silver similar simple since sing siren sister situate six size skate sketch ski skill skin skirt skull slab slam sleep slender slice slide slight slim slogan slot slow slush small smart smile smoke smooth snack snake snap sniff snow soap soccer social sock soda soft solar soldier solid solution solve someone song soon sorry sort soul sound soup source south space spare spatial spawn speak special speed spell spend sphere spice spider spike spin spirit split spoil sponsor spoon sport spot spray spread spring spy square squeeze squirrel stable stadium staff stage stairs stamp stand start state stay steak steel stem step stereo stick still sting stock stomach stone stool story stove strategy street strike strong struggle student stuff stumble style subject submit subway success such sudden suffer sugar suggest suit summer sun sunny sunset super supply supreme sure surface surge surprise surround survey suspect sustain swallow swamp swap swarm swear sweet swift swim swing switch sword symbol symptom syrup system table tackle tag tail talent talk tank tape target task taste tattoo taxi teach team tell ten tenant tennis tent term test text thank that theme then theory there they thing this thought three thrive throw thumb thunder ticket tide tiger tilt timber time tiny tip tired tissue title toast tobacco today toddler toe together toilet token tomato tomorrow tone tongue tonight tool tooth top topic topple torch tornado tortoise toss total tourist toward tower town toy track trade traffic tragic train transfer trap trash travel tray treat tree trend trial tribe trick trigger trim trip trophy trouble truck true truly trumpet trust truth try tube tuition tumble tuna tunnel turkey turn turtle twelve twenty twice twin twist two type typical ugly umbrella unable unaware uncle uncover under undo unfair unfold unhappy uniform unique unit universe unknown unlock until unusual unveil update upgrade uphold upon upper upset urban urge usage use used useful useless usual utility vacant vacuum vague valid valley valve van vanish vapor various vast vault vehicle velvet vendor venture venue verb verify version very vessel veteran viable vibrant vicious victory video view village vintage violin virtual virus visa visit visual vital vivid vocal voice void volcano volume vote voyage wage wagon wait walk wall walnut want warfare warm warrior wash wasp waste water wave way wealth weapon wear weasel weather web wedding weekend weird welcome west wet whale what wheat wheel when where whip whisper wide width wife wild will win window wine wing wink winner winter wire wisdom wise wish witness wolf woman wonder wood wool word work world worry worth wrap wreck wrestle wrist write wrong yard year yellow you young youth zebra zero zone zoo'.split(' ');
  const can = (s) => LIST.filter((w) => w.startsWith(s));
  /** The word that somebody means. The first letters are enough if no other word begins like that, which is so with four of them. */
  const meant = (s) => { s = s.trim().toLowerCase(); if (!s || LIST.includes(s)) return s || null; const all = can(s); return all.length === 1 ? all[0] : null; };

  /** `n` different numbers from 1 to `of`, in order, and none of those in `not`. */
  function some(of, n, not = []) {
    const left = Array.from({ length: of }, (_, i) => i + 1).filter((i) => !not.includes(i)), out = [];
    while (out.length < n) out.push(left.splice(crypto.getRandomValues(new Uint32Array(1))[0] % left.length, 1)[0]);
    return out.sort((a, b) => a - b);
  }

  /** A piece of land with a stone at each corner. The words lie in it in two columns from top to bottom, three to a corner, or it is empty and small. `corners` are those of the drawing
   *  of the key, and then it is that land. With words it is open at first, and `set` closes it with the first `n` stones. */
  function land(words, corners = [[17, 19], [83, 17], [84, 83], [16, 82]]) {
    const at = corners.map(([x, y], i) => `${[22, 376, 380, 22][i] + (x - [17, 83, 84, 16][i]) * 1.5} ${[22, 20, 270, 272][i] + (y - [19, 17, 83, 82][i]) * 1.5}`), box = h('div', { class: `keyland${words ? '' : ' small'}` });
    box.innerHTML = `<svg viewBox="0 0 400 290" aria-hidden="true"><path class="ground" d="M${at.join(' ')}z"/>${at.map((a, i) => `<path class="side" pathLength="1" d="M${a} ${at[(i + 1) % 4]}"/>`).join('')}${at.map((a) => { const [x, y] = a.split(' '); return `<circle r="${words ? 8 : 11}" cx="${x}" cy="${y}"/>`; }).join('')}</svg>`;
    if (words) box.append(h('ol', { class: 'words' }, words.map((w, i) => h('li', { style: `grid-area:${i % 6 + (i % 6 > 2 ? 2 : 1)}/${Math.floor(i / 6) + 1}` }, h('b', {}, w)))));
    const stones = [...box.querySelectorAll('circle')], sides = [...box.querySelectorAll('.side')], order = [0, 3, 1, 2]; // the left column comes first, from its top to its bottom
    box.set = (n) => {
      const is = [0, 1, 2, 3].map((i) => order.indexOf(i) < n);
      stones.forEach((s, i) => s.classList.toggle('is', is[i]));
      sides.forEach((s, i) => s.classList.toggle('is', is[i] && is[(i + 1) % 4]));
      box.classList.toggle('whole', n > 3);
    };
    return box;
  }

  /** Letters to type words with. With `asked` it is only for those words, and otherwise for all 12 or 24 of a key. Like a field it has a `value` and says
   *  `input`, and only whole words are in it. */
  function pad(asked) {
    let list = asked ? asked.map(() => '') : [], at = 0, now = '';
    const shown = h('ol', { class: asked ? 'typed few' : 'typed' }), offers = h('div', { class: 'offers' }), keys = h('div', { class: 'letters' });
    const el = h('div', { class: 'pad', tabindex: 0, autofocus: true, role: 'group', 'aria-label': asked ? 'The words from your paper' : 'Your key' }, shown, offers, keys);
    const most = asked ? asked.length : 24, full = () => at >= most;
    const next = () => { const i = list.indexOf(''); at = i < 0 ? list.length : i; };
    const said = () => { draw(); el.dispatchEvent(new Event('input')); };
    const take = (w) => { if (full()) return; list[at] = w; now = ''; next(); said(); };
    const press = (c) => {
      if (full() || !can(now + c).length) return;
      now += c;
      const all = can(now);
      if (all.length === 1 && all[0] === now) take(now); else draw();
    };
    /** Takes the last letter away, or with none there the word before it. */
    const less = () => {
      if (now) { now = now.slice(0, -1); return draw(); }
      const i = Math.min(at, list.length) - 1;
      if (i < 0) return;
      now = list[i].slice(0, -1); at = i;
      if (asked || i < list.length - 1) list[i] = ''; else list.pop();
      said();
    };
    const change = (i) => { now = ''; list[i] = ''; at = i; said(); };
    function draw() {
      const had = el.contains(document.activeElement); // what is pressed is made anew, and the keys of a keyboard still have to arrive
      const many = asked ? asked.length : list.length + (now ? 1 : 0) > 12 ? 24 : 12, grows = el.isConnected && shown.children.length !== many, top = () => keys.getBoundingClientRect().top, was = grows ? top() : 0;
      shown.style.setProperty('--rows', many / 2); // all of a key’s words stand as on paper, in two columns from top to bottom
      shown.replaceChildren(...Array.from({ length: many }, (_, i) => {
        const n = asked ? asked[i] : i + 1, here = i === at, w = here ? now : list[i] || '';
        const gap = !asked && i % (many / 2) && !(i % (many / 2) % 3); // after every third row
        return h('li', { class: `${here ? 'now' : ''}${gap ? ' gap' : ''}` }, h('i', {}, n), !here && w ? h('button', { 'aria-label': `Word ${n}, ${w}. Change it`, onclick: () => change(i) }, w) : h('b', {}, w));
      }));
      const all = now ? can(now) : [];
      offers.replaceChildren(...[0, 1, 2].map((i) => h('button', { disabled: !all[i], onclick: () => take(all[i]) }, all[i] || '')));
      const after = new Set((now ? all : LIST).map((w) => w[now.length]));
      keys.replaceChildren(...['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((row, y) => h('div', {}, [...row].map((c) => h('button', { disabled: full() || !after.has(c), onclick: () => press(c) }, c)), y === 2 ? h('button', { class: 'less', 'aria-label': 'Delete', onclick: less }, 'Del') : '')));
      if (grows) { // the letters stay under the fingers when there are more places for words
        el.style.marginTop = '';
        const by = top() - was;
        if (by > 0) el.closest('dialog')?.scrollBy(0, by); else if (by < 0) el.style.marginTop = `${parseFloat(getComputedStyle(el).marginTop) - by}px`;
      }
      if (had) el.focus({ preventScroll: true });
    }
    el.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[a-z]$/i.test(e.key)) press(e.key.toLowerCase());
      else if (e.key === 'Backspace') less();
      else if (e.key === ' ') { const w = meant(now); if (w) take(w); } else return;
      e.preventDefault();
    });
    Object.defineProperty(el, 'value', { get: () => list.filter(Boolean).join(' '), set: (s) => { const l = s.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, most); list = asked ? asked.map((_, i) => l[i] || '') : l; now = ''; next(); draw(); } });
    el.list = () => [...list];
    el.wrong = (i) => { list[i] = ''; now = ''; next(); draw(); };
    draw();
    return el;
  }

  /** The same with fields, for a keyboard. */
  function fields(asked) {
    const all = asked.map((n, i) => h('input', { type: 'text', autofocus: !i, 'aria-label': `Word ${n}`, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', maxlength: 12 }));
    const el = h('div', { class: 'askfor' }, asked.map((n, i) => h('label', {}, h('i', {}, n), all[i])));
    all.forEach((f, i) => {
      const whole = () => { const w = meant(f.value); if (w) f.value = w; return w; };
      f.addEventListener('blur', whole);
      f.addEventListener('keydown', (e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        if (e.key === ' ' || all[i + 1]) e.preventDefault();
        if (whole()) all[i + 1]?.focus();
        if (e.key === 'Enter' && all[i + 1]) e.stopPropagation();
      });
    });
    el.list = () => all.map((f) => meant(f.value) || '');
    el.wrong = (i) => { all[i].focus(); all[i].select(); };
    return el;
  }

  return { LIST, meant, some, land, pad, fields };
})();
