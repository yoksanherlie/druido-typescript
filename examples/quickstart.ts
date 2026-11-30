// Quickstart example using @druido/sdk.
//
// Run with:
//   export DRUIDO_API_KEY=drd_...
//   export DRUIDO_BASE_URL=http://127.0.0.1:8080
//   npx tsx examples/quickstart.ts
import { Druido } from '@druido/sdk'

async function main() {
  const client = new Druido({
    defaultRouting: { strategy: 'priority' },
  })

  await using sb = await client.sandboxes.create({
    timeout: 120,
    workloadType: 'quickstart',
  })
  console.log(`Created sandbox ${sb.id} on provider ${sb.provider}`)

  await sb.files.write('/tmp/hello.py', "print('hello from druido')\n")
  const res = await sb.exec('python3 /tmp/hello.py', {
    timeout: 30,
    onStdout: (chunk) => process.stdout.write(chunk),
    check: true,
  })
  console.log(`Exit ${res.exitCode} in ${res.durationMs.toFixed(1)}ms`)

  const stats = await client.stats.get({ groupBy: ['provider', 'workload_type'] })
  console.log(`Tracked ${stats.operations.length} operation group(s)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
