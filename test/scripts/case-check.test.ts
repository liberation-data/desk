import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { caseClashes } from '../../scripts/case-check.mjs'

describe('case-check: no two shipped paths differ only by case (desk#334)', () => {
  it('finds paths that are one file on a case-insensitive file system', () => {
    expect(caseClashes(['dist/editor/editor.js', 'dist/editor/Editor.js', 'dist/editor/index.js'])).toEqual([
      ['dist/editor/editor.js', 'dist/editor/Editor.js'],
    ])
  })

  it('finds none where every path is distinct whatever the case', () => {
    expect(caseClashes(['dist/editor/editor.js', 'dist/editor/EditorView.js', 'src/editor/editor.ts'])).toEqual([])
  })

  it('the editor sources no longer clash', () => {
    expect(caseClashes(readdirSync('src/editor', { recursive: true }))).toEqual([])
  })
})
