import fs from 'fs';
import path from 'path';
import { computeTacticalSchemeBenchmark, TacticalBenchmarkReport } from '../server/analytics/tacticalSchemeBenchmark';
import type { SnapMaster } from '../server/types/football';
import type { CoachTacticalReference } from '../server/analytics/tacticalSchemeBenchmark';

function runBenchmarkCLI() {
  const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/tactical_gold_benchmark.json');
  if (!fs.existsSync(fixturePath)) {
    console.error(`Fixture file not found at ${fixturePath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(fixturePath, 'utf8');
  const fixture = JSON.parse(raw) as {
    snaps: SnapMaster[];
    references: CoachTacticalReference[];
  };

  console.log('========================================================================');
  console.log('           VQC DYNAMIC TACTICAL SCHEME BENCHMARK RUNNER                 ');
  console.log('========================================================================');
  console.log(`Loaded ${fixture.references.length} ground-truth coach reference cards.`);

  const report: TacticalBenchmarkReport = computeTacticalSchemeBenchmark(fixture.snaps, fixture.references);

  console.log('\n--- Partition Breakdown ---');
  console.log(`Development Partition: ${report.developmentCount} snaps`);
  console.log(`Holdout Partition:     ${report.holdoutCount} snaps`);

  console.log('\n--- Scheme Dimension Scorecards ---');
  console.log('Dimension          | Partition   | Samples | Scorable | Matches | Agreement %');
  console.log('-------------------+-------------+---------+----------+---------+------------');
  for (const m of report.metrics) {
    const dim = m.dimension.padEnd(18);
    const part = m.partition.padEnd(11);
    const samp = String(m.samples).padStart(7);
    const scor = String(m.scorable).padStart(8);
    const mat = String(m.exactMatch).padStart(7);
    const rate = m.agreementRate !== null ? `${m.agreementRate.toFixed(1)}%`.padStart(11) : 'N/A'.padStart(11);
    console.log(`${dim} | ${part} | ${samp} | ${scor} | ${mat} | ${rate}`);
  }

  console.log('\n--- Holdout Verification Gates ---');
  console.log(`Holdout Route Concept Agreement: ${report.summary.holdoutRouteAgreementRate}% (Target: >= 85.0%)`);
  console.log(`Holdout Coverage Family Match:   ${report.summary.holdoutCoverageFamilyRate}% (Target: >= 80.0%)`);
  console.log(`Holdout Protection Scheme Rate:  ${report.summary.holdoutProtectionRate}% (Target: >= 80.0%)`);

  if (!report.summary.passesVerificationGates) {
    console.error('\n[FAIL] One or more holdout benchmark verification gates failed.');
    process.exit(1);
  }

  console.log('\n[PASS] All tactical scheme holdout verification gates passed successfully.');
}

runBenchmarkCLI();

