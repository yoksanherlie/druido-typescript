// Prepends a "do not edit" banner to a generated file.
import { readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
const banner =
  '// Generated from spec/openapi.yaml by openapi-typescript. Do not edit.\n' +
  '// Regenerate with `pnpm generate`.\n\n'
const src = readFileSync(file, 'utf8')
if (!src.startsWith(banner)) writeFileSync(file, banner + src)
