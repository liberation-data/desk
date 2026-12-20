// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fromHTML, fromPlainText, isEmptyDoc, readablePastedHTML, toHTML, toPlainText } from '../../src/editor/convert.js'
import { schema } from '../../src/editor/schema.js'

const p = (...content: Parameters<typeof schema.node>[2][]) => schema.node('paragraph', null, content.flat() as never)
const t = (text: string, ...marks: string[]) => schema.text(text, marks.map(m => schema.marks[m]!.create()))

// desk#359: struck text keeps its meaning, in HTML and in plain text.
describe('struck through', () => {
  it('reads <s>, <del>, <strike> and a line-through style as struck, and writes <s> inside italic and bold', () => {
    const html = '<p><s>a</s><del>b</del><strike>c</strike><span style="text-decoration: underline line-through">d</span>' +
      '<span style="text-decoration-line: line-through">e</span><span style="text-decoration: underline">f</span></p>'
    expect(toHTML(fromHTML(html))).toBe('<p><s>abcde</s>f</p>')
    expect(toHTML(schema.node('doc', null, [p([t('x', 'strike', 'strong', 'em')])]))).toBe('<p><strong><em><s>x</s></em></strong></p>')
  })

  it('writes struck text in plain text between ~~, its spaces outside, as one run though part of it is bold', () => {
    const doc = schema.node('doc', null, [p([t('the meeting is'), t(' Monday', 'strike'), t(' and', 'strike', 'strong'), t(' Tuesday')])])
    expect(toPlainText(doc)).toBe('the meeting is ~~Monday and~~ Tuesday')
    expect(toPlainText(schema.node('doc', null, [p([t('a'), t('  ', 'strike'), t('b')])]))).toBe('a  b')
  })

  it('puts a struck link\'s address after the tildes', () => {
    const link = schema.marks.link!.create({ href: 'https://x.org' })
    const doc = schema.node('doc', null, [p([t('see '), schema.text('old', [link, schema.marks.strike!.create()]), t(' docs')])])
    expect(toPlainText(doc)).toBe('see ~~old~~ <https://x.org> docs')
  })

  it('ends a struck run at a line break, so each line reads back struck', () => {
    const doc = schema.node('doc', null, [p([t('a', 'strike'), schema.node('hard_break', null, undefined, [schema.marks.strike!.create()]), t('b', 'strike')])])
    expect(toPlainText(doc)).toBe('~~a~~\n~~b~~')
    expect(toHTML(fromPlainText(toPlainText(doc)))).toBe('<p><s>a</s><br><s>b</s></p>')
  })

  it('reads nested <s><del> as struck once, and a raised number inside <s> raised', () => {
    expect(toHTML(fromHTML('<p><s>a<del>b</del></s> 10<s><sup>6</sup></s></p>'))).toBe('<p><s>ab</s> 10<s>⁶</s></p>')
  })

  it('reads ~~ runs Markdown\'s way: ~~~~ and a lone ~ as they are, ~~a~~b~~c~~ as two', () => {
    expect(toHTML(fromPlainText('~~~~ and a~b'))).toBe('<p>~~~~ and a~b</p>')
    expect(toHTML(fromPlainText('~~a~~b~~c~~'))).toBe('<p><s>a</s>b<s>c</s></p>')
  })

  it('reads ~~text~~ in plain text as struck, and back the same, but not ~~ with a space just inside', () => {
    const doc = fromPlainText('the meeting is ~~Monday~~ Tuesday\n~~a b~~ and ~~ no~~ and ~~no ~~')
    expect(toHTML(doc)).toBe('<p>the meeting is <s>Monday</s> Tuesday<br><s>a b</s> and ~~ no~~ and ~~no ~~</p>')
    expect(toPlainText(doc)).toBe('the meeting is ~~Monday~~ Tuesday\n~~a b~~ and ~~ no~~ and ~~no ~~')
  })
})

describe('plain text in', () => {
  it('reads quotes, lists and line breaks into the schema', () => {
    const doc = fromPlainText('Hi,\nthere\n\nOn Monday, Sam wrote:\n> Two things:\n> - tea\n> - cake\n\n3. third\n4. fourth')
    expect(toHTML(doc)).toBe(
      '<p>Hi,<br>there</p><p>On Monday, Sam wrote:</p><blockquote><p>Two things:</p><ul><li><p>tea</p></li><li><p>cake</p></li></ul></blockquote>' +
        '<ol start="3"><li><p>third</p></li><li><p>fourth</p></li></ol>',
    )
  })

  it('makes an empty document of nothing', () => {
    expect(isEmptyDoc(fromPlainText(''))).toBe(true)
    expect(isEmptyDoc(fromPlainText('x'))).toBe(false)
  })
})

describe('plain text out', () => {
  it('writes quotes with "> ", deeper ones with ">>", and lists with their markers', () => {
    const doc = fromPlainText('Mine\n\n> Theirs\n>\n>> Older\n\n- a\n- b\n\n2. two\n3. three')
    expect(toPlainText(doc)).toBe('Mine\n\n> Theirs\n>\n>> Older\n\n- a\n- b\n\n2. two\n3. three')
  })

  it('reads back as what it wrote', () => {
    const text = 'Hi,\n\nOn Monday, Sam wrote:\n> Two things:\n>\n> - tea that\n>   wraps\n> - cake\n\nYes to both.'
    expect(toPlainText(fromPlainText(toPlainText(fromPlainText(text))))).toBe(toPlainText(fromPlainText(text)))
    expect(toPlainText(fromPlainText(text))).toContain('> - tea that wraps')
  })

  it('gives a link its address after it, unless the text is the address', () => {
    const link = (href: string) => schema.marks.link.create({ href })
    const doc = schema.node('doc', null, [
      p([schema.text('the docs', [link('https://example.com/docs')]), schema.text(' and '), schema.text('https://example.com', [link('https://example.com')])]),
      p([schema.text('sam@example.com', [link('mailto:sam@example.com')])]),
    ])
    expect(toPlainText(doc)).toBe('the docs <https://example.com/docs> and https://example.com\n\nsam@example.com')
  })

  it('gives a link its address once, after all its text, though part of it is bold', () => {
    expect(toPlainText(fromHTML('<p><a href="https://example.com">the <b>new</b> docs</a> here</p>'))).toBe('the new docs <https://example.com> here')
    expect(toPlainText(fromHTML('<p><a href="https://example.com">https://example.<b>com</b></a></p>'))).toBe('https://example.com')
  })

  it('drops bold and italic, as plain text has neither', () => {
    expect(toPlainText(schema.node('doc', null, [p([t('so '), t('very', 'strong', 'em'), t(' good')])]))).toBe('so very good')
  })
})

describe('HTML', () => {
  it('writes marks in one order, and escapes everything', () => {
    const doc = schema.node('doc', null, [p([t('<b>&"', 'em', 'strong')])])
    expect(toHTML(doc)).toBe('<p><strong><em>&lt;b&gt;&amp;&quot;</em></strong></p>')
  })

  it('reads what the schema holds and drops the rest: scripts, styles, images, tables as text', () => {
    const doc = fromHTML(
      '<style>p{color:red}</style><script>alert(1)</script><p style="color:red">Hi <b>there</b> <img src="https://example.com/x.png" onerror="alert(1)"></p>' +
        '<table><tr><td>cell</td></tr></table><blockquote><p>old</p></blockquote>',
    )
    expect(toHTML(doc)).toBe('<p>Hi <strong>there</strong></p><p>cell</p><blockquote><p>old</p></blockquote>')
  })

  it('keeps links to the web and mail, and only their text for any other kind', () => {
    const doc = fromHTML('<p><a href="https://example.com">web</a> <a href="mailto:a@example.com">mail</a> <a href="javascript:alert(1)">js</a> <a href="data:text/html,x">data</a></p>')
    expect(toHTML(doc)).toBe(
      '<p><a href="https://example.com" rel="noopener noreferrer nofollow">web</a> <a href="mailto:a@example.com" rel="noopener noreferrer nofollow">mail</a> js data</p>',
    )
  })

  it('reads a link’s address as a browser does, its tabs and line breaks dropped, so its plain text starts no line', () => {
    const doc = fromHTML('<p><a href=" https://example.com/a\n> not a quote">t</a></p>')
    expect(toPlainText(doc)).toBe('t <https://example.com/a> not a quote>')
    expect(toHTML(doc)).toBe('<p><a href="https://example.com/a&gt; not a quote" rel="noopener noreferrer nofollow">t</a></p>')
  })

  it('puts one link around all its text, though part of it is bold', () => {
    expect(toHTML(fromHTML('<p><a href="https://example.com">the <b>new</b> docs</a></p>'))).toBe(
      '<p><a href="https://example.com" rel="noopener noreferrer nofollow">the <strong>new</strong> docs</a></p>',
    )
  })

  it('escapes a link’s address, and writes no link the schema was made to hold unsafely', () => {
    const link = (href: string) => schema.marks.link.create({ href })
    const doc = schema.node('doc', null, [
      p([schema.text('x', [link('https://example.com/?a=1&b="><script>')]), schema.text('y', [link('javascript:alert(1)')])]),
    ])
    expect(toHTML(doc)).toBe('<p><a href="https://example.com/?a=1&amp;b=&quot;&gt;&lt;script&gt;" rel="noopener noreferrer nofollow">x</a>y</p>')
    expect(toPlainText(doc)).toBe('x <https://example.com/?a=1&b="><script>>y')
  })

  it('reads bold and italic written as styles, and only heavy weights as bold', () => {
    expect(toHTML(fromHTML('<p><span style="font-weight:700">b</span><span style="font-weight:400">n</span><span style="font-style:italic">i</span></p>'))).toBe(
      '<p><strong>b</strong>n<em>i</em></p>',
    )
  })

  it('does not read Google Docs’ normal-weight <b> wrapper as bold', () => {
    expect(toHTML(fromHTML('<b style="font-weight:normal"><p>plain</p></b>'))).toBe('<p>plain</p>')
  })

  it('reads a numbered list’s start, and a bad one as 1', () => {
    expect(toHTML(fromHTML('<ol start="4"><li>d</li></ol><ol start="x"><li>a</li></ol>'))).toBe(
      '<ol start="4"><li><p>d</p></li></ol><ol><li><p>a</p></li></ol>',
    )
    for (const start of ['', '1e9', '2.5']) expect(toHTML(fromHTML(`<ol start="${start}"><li>a</li></ol>`))).toBe('<ol><li><p>a</p></li></ol>')
    expect(toHTML(fromHTML('<ol start="-2"><li>a</li></ol>'))).toBe('<ol start="-2"><li><p>a</p></li></ol>')
  })

  it('drops the <br> a block ends with, which a browser draws as no line, as Gmail writes every line', () => {
    const doc = fromHTML('<div>Reply<br></div><div><br></div><div>On Monday, Sam wrote:<br>Hi<br></div>')
    expect(toHTML(doc)).toBe('<p>Reply</p><p><br></p><p>On Monday, Sam wrote:<br>Hi</p>')
    expect(toPlainText(doc)).toBe('Reply\n\n\n\nOn Monday, Sam wrote:\nHi')
  })

  it('keeps a <pre>’s lines as lines, as a plain-text message shown as HTML has them', () => {
    const doc = fromHTML('<p>Sam wrote:</p><pre>Hi,\nTwo things:\n- tea\n</pre>')
    expect(toHTML(doc)).toBe('<p>Sam wrote:</p><p>Hi,<br>Two things:<br>- tea</p>')
  })

  it('reads text set back to a normal weight inside bold as not bold, as Google Docs writes it', () => {
    expect(toHTML(fromHTML('<p><b>bold <span style="font-weight:400">not</span></b></p>'))).toBe('<p><strong>bold </strong>not</p>')
  })

  it('writes an empty line, and a break that ends a line, so a reader draws them as the editor does', () => {
    // An empty <p>, or a <br> at a block's end, draws no line in a browser: one more <br> makes it one.
    const doc = schema.node('doc', null, [p([t('Hi')]), p(), p([t('a'), schema.node('hard_break')]), p([t('b')])])
    expect(toHTML(doc)).toBe('<p>Hi</p><p><br></p><p>a<br><br></p><p>b</p>')
    expect(fromHTML(toHTML(doc)).eq(doc)).toBe(true)
  })

  it('makes an empty document of empty HTML', () => {
    expect(isEmptyDoc(fromHTML(''))).toBe(true)
  })
})

// desk#341: the schema has no tables and no raised text, and dropping them changed what a message said.
describe('fromHTML, with what the schema cannot hold', () => {
  it('reads a table as a line a row, its cells apart, its caption first, a table in a cell included', () => {
    const html = `<table><caption>Q3</caption><thead><tr><th>Month</th><th>Rides</th></tr></thead>
      <tbody><tr><td>July</td><td><b>10</b></td></tr><tr><td>August</td><td>20</td></tr>
      <tr><td><table><tr><td>a</td><td>b</td></tr></table></td><td>c</td></tr></tbody></table><p>After</p>`
    expect(toPlainText(fromHTML(html))).toBe('Q3\n\nMonth Rides\n\nJuly 10\n\nAugust 20\n\na b\n\nc\n\nAfter')
    expect(toHTML(fromHTML('<table><tr><td>10</td><td>20</td></tr></table>'))).toBe('<p>10 20</p>')
    // A raised number in a cell is raised once its row is a line.
    expect(toPlainText(fromHTML('<table><tr><td>10<sup>6</sup></td><td>H<sub>2</sub>O</td></tr></table>'))).toBe('10⁶ H₂O')
  })

  it('reads a raised or lowered number as one, and leaves other raised text on the line', () => {
    expect(toPlainText(fromHTML('<p>10<sup>6</sup> rides, H<sub>2</sub>O, 10<sup>-3</sup>, the 1<sup>st</sup></p>'))).toBe('10⁶ rides, H₂O, 10⁻³, the 1st')
    // Every digit and sign, raised and lowered.
    expect(toPlainText(fromHTML('<p><sup>0123456789+-=()</sup> <sub>0123456789+-=()</sub></p>'))).toBe('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎')
    // The minus sign, the hyphen, and the en dash a word processor writes for one: 10–3 would read as a range.
    expect(toPlainText(fromHTML('<p>10<sup>−3</sup> 10<sup>‐3</sup> 10<sup>–3</sup> x<sub>n–1</sub> x<sub>–1</sub></p>'))).toBe('10⁻³ 10⁻³ 10⁻³ xn–1 x₋₁')
    // A footnote's link and the bold around a number stay; the spaces inside the <sup> go.
    expect(toHTML(fromHTML('<p>10<sup> 2 </sup> m<sup><a href="https://x.org">1</a></sup> <sub><b>3</b></sub></p>'))).toBe(
      '<p>10² m<a href="https://x.org" rel="noopener noreferrer nofollow">¹</a> <strong>₃</strong></p>',
    )
  })

  it('does the same for pasted HTML', () => {
    const pasted = readablePastedHTML('<meta charset="utf-8"><table><tr><td>10</td><td>20</td></tr></table><p>x<sup>2</sup></p>')
    expect(pasted).toBe('<p>10\t20</p><p>x<sup>²</sup></p>')
  })
})
