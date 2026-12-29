#!/usr/bin/env python3
"""Build the NTK Tamil word list.
Sources: ta_IN Hunspell (MPL 1.1) expanded by unmunch, open-tamil (MIT) TamilVU dictionary,
noun list and corpus word frequencies. Filters words that break Tamil phonotactic rules
and generates verb person endings from stems seen in the corpus."""
import sys, os, re, gzip, collections
hun, ot, out = sys.argv[1], sys.argv[2], sys.argv[3]
nc = sys.argv[4] if len(sys.argv) > 4 else None
T = re.compile(r'^[\u0B80-\u0BFF]+$')
PULLI = '\u0bcd'
SIGNS = set('\u0bbe\u0bbf\u0bc0\u0bc1\u0bc2\u0bc6\u0bc7\u0bc8\u0bca\u0bcb\u0bcc\u0bcd\u0b82')
BADSTART = SIGNS | set('ணறனழளங')
HARD = {'க': 'க', 'ச': 'ச', 'த': 'த', 'ப': 'ப', 'ட': 'டகசப', 'ற': 'றகசப', 'ந': 'தநய'}
LOAN_OK = {'கத', 'பத', 'கஷ', 'டர', 'தர', 'பர', 'கர', 'டல', 'கல', 'பல'}
def valid(w):
    if not T.match(w) or len(w) < 2 or w[0] in BADSTART: return False
    if w[1] == PULLI: return False
    if PULLI + PULLI in w: return False
    for i in range(len(w) - 2):
        if w[i+1] != PULLI or w[i+2] == PULLI: continue
        c1, c2 = w[i], w[i+2]
        # three consonants in a row allowed only after ய் ர் ழ் (e.g. ர்க்க)
        if w[i+3:i+4] == PULLI and c1 not in 'யரழ': return False
        # hard consonants and ந் combine only with listed consonants (மெய்ம்மயக்கம்)
        if c1 in HARD and c2 not in HARD[c1] and (c1 + c2) not in LOAN_OK: return False
    return True
words = set()
words |= {l.split('/')[0].strip() for l in open(hun, encoding='utf8', errors='ignore')}
for f in ['solthiruthi/data/tamilvu_dictionary_words.txt', 'webapp/opentamilapp/all-tamil-nouns.txt']:
    words |= {l.strip() for l in open(f'{ot}/{f}', encoding='utf8', errors='ignore')}
freq = collections.Counter()
for l in open(f'{ot}/examples/speller/out-tamil-words.txt', encoding='utf8', errors='ignore'):
    w, _, c = l.rstrip().rpartition(':')
    if c.isdigit(): freq[w] += int(c)
words |= {w for w, c in freq.items() if c >= 2}
if nc:
    # Neechalkaran's Tamil-corpus (data behind Vaani's word engine): root words with derivations,
    # Tamil Lexicon, Winslow/Fabricius/Kadirvelu/McAlpin dictionaries, Wiktionary, TVA terminology,
    # Sorkuvai, and CC-licensed blog text (words seen twice or more).
    import glob
    TOK = re.compile(r'[\u0B80-\u0BFF]+')
    files = ['Most used Rootwords.csv', 'Winslow.csv', 'Fabricius Dictionary.csv', 'Kadirvelu Dictionary.csv',
             'McAlpin Dictionary.csv', 'lddttam.csv', 'Wiktionary words.csv', 'Tamil Terminology by TVA.csv']
    files += [os.path.basename(f) for f in glob.glob(f'{nc}/sorkuvai*.csv')]
    for f in files:
        for l in open(f'{nc}/{f}', encoding='utf8', errors='ignore'):
            words.update(TOK.findall(l))
    bf = collections.Counter()
    for f in ['badriseshadri_in.txt', 'gnutamil_blogspot_com.txt', 'vaiyan.txt', 'tech_neechalkaran_com.txt']:
        if os.path.exists(f'{nc}/{f}'):
            bf.update(TOK.findall(open(f'{nc}/{f}', encoding='utf8', errors='ignore').read()))
    words |= {w for w, c in bf.items() if c >= 2}
words = {w for w in words if valid(w)}
E_ = ['ேன்', 'ோம்', 'ாய்', 'ீர்கள்', 'ான்', 'ாள்', 'ார்', 'ார்கள்']
seen = collections.defaultdict(set)
for w in words | {w for w in freq if valid(w)}:
    for e in E_:
        if w.endswith(e) and len(w) > len(e) + 2 and w[-len(e)-1] != PULLI:
            seen[w[:-len(e)]].add(e)
for st, es in seen.items():
    if len(es) >= 2: words |= {st + e for e in E_}
with gzip.open(out, 'wt', encoding='utf8') as g:
    g.write('\n'.join(sorted(words)) + '\n')
print('words:', len(words))
