import test from 'node:test'
import assert from 'node:assert/strict'
import { MODEL_ABILITY_OPTIONS } from '../src/enums/model.js'
import zh from '../src/locales/lang/zh-CN/pages.js'
import en from '../src/locales/lang/en-US/pages.js'

test('MODEL_ABILITY_OPTIONS keeps existing keys and provides complete i18n labels', () => {
    const values = MODEL_ABILITY_OPTIONS.map((item) => item.value)
    assert.equal(new Set(values).size, values.length, 'ability values must be unique')

    for (const required of ['stream', 'tool_call', 'reasoning', 'structured_output', 'vision', 'prompt_caching']) {
        assert.ok(values.includes(required), `missing expected ability: ${required}`)
    }

    for (const item of MODEL_ABILITY_OPTIONS) {
        assert.ok(zh[item.labelKey], `missing zh-CN label for ${item.labelKey}`)
        assert.ok(en[item.labelKey], `missing en-US label for ${item.labelKey}`)
    }
})
