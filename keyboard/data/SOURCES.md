# Where the words come from

`en_US.words` holds no text of anybody. It holds words, how often they are used, and how often one follows another, counted in the sources below and packed by `core/src/bin/pack.rs`. Counts that were too small to tell anything are left out.

| Source | What is taken | License |
|---|---|---|
| Android Open Source Project, LatinIME, `en_US` word list | 160,000 words with a rough frequency, what is offensive, common misspellings | Apache License 2.0 |
| Tatoeba, English sentences | counts of words, pairs and rows of three | CC BY 2.0 FR, by the people of tatoeba.org |
| Mozilla Common Voice, sentence collector and sentences from Wikipedia | the same | CC0 1.0 |
| Taskmaster-1 and Taskmaster-2, Google | the same, from conversations | CC BY 4.0 |
| MASC, American National Corpus | the same, without its mail, spam and technical parts | free for any use |
| `added.txt` and `fixes.txt` in this folder | words that are missing in the others, and a few misspellings | ours, AGPL |
| BIP-39, English word list | only a mark on 2,048 words, so that a row of them is never learned | MIT |

The emoji and their names in `phone/assets/emoji.txt` come from Unicode's `emoji-test.txt` 16.0 and the annotations of the CLDR 46, under the Unicode License 3. `emoji.py` makes the file.

## Only for measuring

None of this is in the app or in the counts.

| Source | What for | License |
|---|---|---|
| Enron Mobile Email Dataset, Vertanen and Kristensson, 2011 | sentences people wrote on phones, half to set the numbers of the decoder, half to report | published for the evaluation of text entry, with no license stated |
| Tatoeba, 1,083 sentences that were taken out before counting | sentences to report | CC BY 2.0 FR |
| swipe.futo.org, FUTO | words that people glided over, some sessions to set the numbers, others to report | MIT |

## How to make it again

```
keyboard/data/gather.py FOLDER          about 150 MB to download
cargo run --release -p suite-keyboard --bin pack FOLDER keyboard/data/en_US.words
```

`gather.py` writes the texts that are counted and, apart from them, the sentences that only measure. Another language needs a word list in the same form, texts, and a layout in `Plan.java`.

## The sign for sats

`res/font/inter.ttf` is a part of Inter with one sign more, which `sats.py` draws at U+24C8. The font stays under the SIL Open Font License.
