# 설명서(문서 XML) → 사이트용 guide.html.  사용: python3 tools/guide_html.py <읽기 결과 파일> <출력 html>
import json, sys, html
import xml.etree.ElementTree as ET
raw = open(sys.argv[1], encoding='utf-8').read()
try:
    d = json.loads(raw); d = json.loads(d[0]['text']) if isinstance(d, list) else d
except Exception:
    d = json.loads(raw[raw.index('{'):])
root = ET.fromstring(d['data']['xml'])
esc = html.escape
def inline(e):
    out = []
    for c in e:
        if c.tag == 'text':
            kids = list(c)
            if not kids: out.append(esc(c.text or ''))
            else:
                for k in kids:
                    t = esc(''.join(k.itertext()))
                    if k.tag == 'bold': out.append('<b>%s</b>' % t)
                    elif k.tag == 'code': out.append('<code>%s</code>' % t)
                    elif k.tag == 'link': out.append('<a href="%s">%s</a>' % (esc(k.get('href') or c.get('href') or 'https://zoohc.github.io/wearlab/'), t))
                    else: out.append(t)
                    if k.tail: out.append(esc(k.tail))
                if c.text: out.insert(len(out) - len(kids), esc(c.text))
        elif c.tag == 'date': out.append(esc(c.get('value') or ''))
        elif c.tag == 'mention': pass
        elif c.tag == 'break': out.append('<br>')
    return ''.join(out)
toc, body, n = [], [], 0
def block(e):
    global n
    if e.tag == 'paragraph':
        hd = e.get('heading'); t = inline(e)
        if hd:
            n += 1; hid = 's%d' % n
            if hd == '2': toc.append((hid, ''.join(e.itertext())))
            return '<h%s id="%s">%s</h%s>' % (hd, hid, t, hd)
        t = t.rstrip(' ·'); return '<p>%s</p>' % t if t else ''
    if e.tag == 'table':
        rows = []
        for r in e.iter('row'):
            cells = []
            for c in r.findall('cell'):
                tag = 'th' if c.get('header') == 'true' else 'td'
                cells.append('<%s>%s</%s>' % (tag, '<br>'.join(inline(p) for p in c.findall('paragraph')), tag))
            rows.append('<tr>%s</tr>' % ''.join(cells))
        return '<div class="tw"><table>%s</table></div>' % ''.join(rows)
    if e.tag == 'list':
        tag = 'ol' if e.get('kind') == 'ordered' else 'ul'
        return '<%s>%s</%s>' % (tag, ''.join('<li>%s</li>' % ''.join(block(k) for k in li) for li in e.findall('listItem')), tag)
    if e.tag == 'codeBlock': return '<pre><code>%s</code></pre>' % esc(''.join(e.itertext()))
    return ''
for e in root: body.append(block(e))
page = '''<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>WearLab 사용 설명서</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0d0f13">
<link rel="icon" href="icon.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+KR:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--ink:#e9edf2;--ink2:#9aa5b1;--bg:#0d0f13;--card:#14171c;--line:rgba(255,255,255,.09);--accent:#35c8ff;color-scheme:dark}
*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.65 'IBM Plex Sans KR',system-ui,-apple-system,'Apple SD Gothic Neo',sans-serif;word-break:keep-all;overflow-wrap:anywhere}
header{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top,0px) + 10px) 16px 10px;background:rgba(13,15,19,.86);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
header b{font:600 17px 'Chakra Petch',sans-serif;color:var(--accent);letter-spacing:.02em}header span{color:var(--ink2);font-size:13px;flex:1}
header a{display:inline-flex;align-items:center;height:36px;padding:0 14px;border-radius:11px;background:var(--accent);color:#03131b;font-weight:600;font-size:13.5px;text-decoration:none}
main{max-width:860px;margin:0 auto;padding:8px 18px calc(env(safe-area-inset-bottom,0px) + 64px)}
h1{font-size:26px;line-height:1.25;margin:26px 0 6px}h2{font-size:20px;margin:44px 0 10px;padding-top:14px;border-top:1px solid var(--line);scroll-margin-top:64px}h3{font-size:16px;margin:28px 0 8px;color:#cfe9f7}
p{margin:10px 0}a{color:var(--accent)}b{font-weight:600}
code{font:13px 'IBM Plex Mono',ui-monospace,Menlo,monospace;background:rgba(255,255,255,.07);padding:1px 5px;border-radius:5px}pre{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;overflow:auto}pre code{background:none;padding:0}
nav{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0 4px}nav a{font-size:13px;padding:5px 11px;border-radius:99px;background:rgba(255,255,255,.06);border:1px solid var(--line);color:var(--ink);text-decoration:none}
.tw{overflow-x:auto;margin:12px -4px;border:1px solid var(--line);border-radius:12px;background:var(--card)}table{border-collapse:collapse;width:100%;font-size:13.5px;line-height:1.5}
th,td{text-align:left;vertical-align:top;padding:8px 11px;border-bottom:1px solid var(--line);min-width:88px}th{color:var(--ink2);font-weight:500;white-space:nowrap;background:rgba(255,255,255,.03)}tr:last-child td{border-bottom:0}
ul,ol{padding-left:22px}li p{margin:4px 0}
</style></head><body>
<header><b>WearLab</b><span>사용 설명서</span><a href="./">앱 열기</a></header>
<main>@@FIRST@@<nav>@@TOC@@</nav>@@REST@@</main></body></html>'''
first = body[0]; rest = [b for b in body[1:] if b]
open(sys.argv[2], 'w', encoding='utf-8').write(page.replace('@@FIRST@@', first).replace('@@TOC@@', ''.join('<a href="#%s">%s</a>' % t for t in toc)).replace('@@REST@@', '\n'.join(rest)))
print('guide', len(rest), 'blocks', len(toc), 'sections')
