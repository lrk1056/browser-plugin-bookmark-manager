let passed = 0;
const failures = [];

export function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`  ✗ ${name}: ${error.message}`);
  }
}

export function summary(label) {
  const total = passed + failures.length;
  console.log(`\n${passed} passed, ${failures.length} failed, ${total} total (${label})`);
  if (failures.length) process.exitCode = 1;
}
