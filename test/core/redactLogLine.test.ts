import { describe, expect, it } from 'vitest'
import { hostLogs, MAX_LOG_TEXT, redactLogLine } from '../../src/core/index.js'

/** Each pattern: a line with a secret, the line hidden, and a near miss that stays as it is. */
const PATTERNS: readonly { name: string; secret: string; hidden: string; nearMiss: string }[] = [
  { name: 'Hugging Face', secret: 'pulling with hf_AbCdEf123456789xyz now', hidden: 'pulling with hf_[hidden] now', nearMiss: 'hf_hub loaded, cfg_hf_abcdefghij kept' },
  { name: 'Bearer', secret: 'Authorization: Bearer abc.DEF-123_456~+/=', hidden: 'Authorization: Bearer [hidden]', nearMiss: 'the Bearer of bad news' },
  { name: 'Basic', secret: 'Authorization: basic dXNlcjpwYXNzd29yZA==', hidden: 'Authorization: basic [hidden]', nearMiss: 'Basic setup done' },
  { name: 'sk-', secret: 'key sk-proj-AbCdEfGhIjKlMnOpQrStUv12', hidden: 'key sk-[hidden]', nearMiss: 'sk-learn and risk-free-and-a-very-long-word' },
  { name: 'sk-ant-', secret: 'using sk-ant-api03-AbCdEfGhIjKlMnOpQrSt', hidden: 'using sk-ant-[hidden]', nearMiss: 'task-ant-AbCdEfGhIjKlMnOpQrSt' },
  { name: 'ghp_', secret: 'push ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123', hidden: 'push ghp_[hidden]', nearMiss: 'ghp_short, sghp_AbCdEfGhIjKlMnOpQrStUvWxYz' },
  { name: 'gho_', secret: 'gho_AbCdEfGhIjKlMnOpQrStUvWxYz0123', hidden: 'gho_[hidden]', nearMiss: 'gho_ghost' },
  { name: 'github_pat_', secret: 'github_pat_11AbCdEfG0123456789_abcdefghij', hidden: 'github_pat_[hidden]', nearMiss: 'github_pat_ is how they start' },
  {
    name: 'JWT',
    secret: 'cookie eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk;',
    hidden: 'cookie eyJ[hidden];',
    nearMiss: 'eyJhbGciOiJIUzI1NiJ9.json and keyJ.a.b',
  },
  { name: 'AWS access key', secret: 'id AKIAIOSFODNN7EXAMPLE and ASIAIOSFODNN7EXAMPLE', hidden: 'id AKIA[hidden] and ASIA[hidden]', nearMiss: 'AKIAIOSFODNN7EXAMPL AKIAIOSFODNN7EXAMPLE1 akiaiosfodnn7example' },
  { name: 'NAME=value', secret: 'env API_KEY=s3cret OPENAI_API_KEY=abc', hidden: 'env API_KEY=[hidden] OPENAI_API_KEY=[hidden]', nearMiss: 'MONKEY=banana API_KEY_ID=7 KEYS=3' },
  { name: 'Studio secret names', secret: 'HF_TOKEN=abc HUGGING_FACE_HUB_TOKEN="abc" FORNAX_STUDIO_SECRET=xyz', hidden: 'HF_TOKEN=[hidden] HUGGING_FACE_HUB_TOKEN="[hidden]" FORNAX_STUDIO_SECRET=[hidden]', nearMiss: 'max_tokens=512 tokenizer=bpe' },
  { name: 'a header or YAML', secret: 'x-fornax-studio-secret: abc123 HF_TOKEN:abc', hidden: 'x-fornax-studio-secret: [hidden] HF_TOKEN:[hidden]', nearMiss: 'Missing key: model_path; token: none' },
  { name: 'AWS secret', secret: 'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG', hidden: 'aws_secret_access_key = [hidden]', nearMiss: 'aws_secret_access_key_id = AKIA0' },
  { name: 'password', secret: 'run --password=hunter22 --db-password hunter', hidden: 'run --password=[hidden] --db-password hunter', nearMiss: 'passwords=3 keyboard=us' },
  { name: 'a URL query', secret: 'GET /cb?code=1&access_token=abc123&state=x', hidden: 'GET /cb?code=1&access_token=[hidden]&state=x', nearMiss: 'GET /cb?tokens=5&tokenizer=bpe' },
  { name: 'JSON', secret: '{"api_key": "my pass phrase", "auth_token":"x\\"y", "token": 5}', hidden: '{"api_key": "[hidden]", "auth_token":"[hidden]", "token": 5}', nearMiss: '{"max_tokens": 512, "keyboard": "us", "monkey": "x"}' },
]

describe('redactLogLine', () => {
  for (const { name, secret, hidden, nearMiss } of PATTERNS) {
    it(`hides ${name}, keeping its prefix, and leaves a near miss`, () => {
      expect(redactLogLine(secret)).toBe(hidden)
      expect(redactLogLine(nearMiss)).toBe(nearMiss)
    })
  }

  it('hides a name whose value is a token whole, the token pattern first', () => {
    expect(redactLogLine('HF_TOKEN=hf_AbCdEf123456789')).toBe('HF_TOKEN=[hidden]')
    expect(redactLogLine('"token": "Bearer abcdefgh12345"')).toBe('"token": "[hidden]"')
  })

  it('hides known secrets literally, as [hidden] with no prefix, the longest first', () => {
    expect(redactLogLine('a.b+c*d(e)[f]$ here and a.b+c*d?', ['a.b+c*d(e)[f]$', 'a.b+c*d?'])).toBe('[hidden] here and [hidden]')
    expect(redactLogLine('axb+c*d? is not a.b+c*d?', ['a.b+c*d?'])).toBe('axb+c*d? is not [hidden]')
    expect(redactLogLine('secret-one-two and secret-one', ['secret-one', 'secret-one-two'])).toBe('[hidden] and [hidden]')
    expect(redactLogLine('hf_AbCdEf123456789', ['hf_AbCdEf123456789'])).toBe('[hidden]')
  })

  it('leaves known secrets under 8 characters, and empty ones', () => {
    expect(redactLogLine('the word apple', ['apple', '', 'the word'])).toBe('[hidden] apple')
    expect(redactLogLine('nothing here', [''])).toBe('nothing here')
  })

  it('is idempotent: hiding twice is hiding once', () => {
    const known = ['my-own-secret-value']
    for (const line of [...PATTERNS.map(p => p.secret), 'my-own-secret-value at HF_TOKEN=hf_abcdefghij, Bearer eyJa.b.c'])
      expect(redactLogLine(redactLogLine(line, known), known)).toBe(redactLogLine(line, known))
  })

  it("is the host's to call: hostLogs, on the app's side, passes a line's text on as the host sent it", async () => {
    const text = 'API_KEY=abc hf_AbCdEf123456789'
    const line = { n: 1, time: null, level: 'info', source: 'Server', text }
    const logs = hostLogs({ logs: { sources: async () => [], start: async () => ({ lines: [line], older: null }), stop() {}, older: async () => null, onLines: () => () => {} } })
    expect((await logs!.start('server'))!.lines[0]!.text).toBe(text)
  })

  it('leaves a line with no secret as it is', () => {
    const line = 'INFO 12:00:01 loaded Qwen3-4B (4.0 GB) on Vulkan, 512 tokens/s, risk-free'
    expect(redactLogLine(line)).toBe(line)
  })

  it('cuts text past MAX_LOG_TEXT first, as hostLogs would', () => {
    const out = redactLogLine(`${'x'.repeat(MAX_LOG_TEXT)} API_KEY=abc`)
    expect(out).toHaveLength(MAX_LOG_TEXT)
    expect(out.endsWith('…')).toBe(true)
    // Hidden, a short value grows: the line is cut again to stay within the bound.
    const grown = redactLogLine(`${'y'.repeat(MAX_LOG_TEXT - 12)} token=a`)
    expect(grown).toHaveLength(MAX_LOG_TEXT)
    expect(grown.endsWith(' token=[hid…')).toBe(true)
  })

  it('finishes fast on long adversarial lines', () => {
    const lines = [
      'a='.repeat(4096),
      'Bearer '.repeat(1200),
      'key='.repeat(2048),
      '_key: '.repeat(1400),
      '"key": "'.repeat(1024),
      'sk-'.repeat(2800),
      'eyJ-'.repeat(2048),
      'eyJa.'.repeat(1600),
      'hf_'.repeat(2800),
      'AKIA'.repeat(2048),
      `${'\t'.repeat(8000)}x`,
    ]
    const known = Array.from({ length: 50 }, (_, i) => `known-secret-${i}`)
    const started = performance.now()
    for (const line of lines) expect(redactLogLine(line, known).length).toBeLessThanOrEqual(MAX_LOG_TEXT)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
