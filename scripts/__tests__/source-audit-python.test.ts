import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('runs the public standalone, prepared and bounded batch oracle controls in normal verification', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_uslm_fidelity*.py'],
  { encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 ** 2 });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 30_000);

it('checks independently pinned typed reader and composed query archive fixtures in normal CI', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/__tests__'), '-p', 'test_reader_typed_ingress.py'],
  { encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 ** 2 });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 30_000);

it('checks the independent ownerless appendix notice source census without publishing', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_appendix_notice_census.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks the source-free streamed owner roster protocol without publishing', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_streamed_owner_roster.py'],
  { encoding: 'utf8', timeout: 20_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 25_000);

it('checks independent ordered regular-title census without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_ordered_census.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks source-free coverage accounting and digest-only census isolation without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_release_coverage.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks independent streaming regular-title census without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_streaming_census.py'],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 20_000);

it('checks exact renumbered status witness policy without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_status_policy.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks unknown publisher status diagnostics without census authority', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_status_diagnostic.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks candidate-only regular roster production and independent comparator handoff', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_candidate_roster.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 15_000);

it('checks immutable source-free release checkpoint metadata without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_release_checkpoint.py'],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 20_000);

it('checks versioned held-source checkpoint inventory without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_release_checkpoint_v2.py'],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 20_000);

it('checks bounded fresh member measurement without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_measurement.py'],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 20_000);

it('checks fresh measurement normalization without publication', () => {
  const result = spawnSync('python3', ['-BO', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_measurement_normalization.py'],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 20_000);

it('checks independent title-root observation and authenticated EOF without publication', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_title_root_observation.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks the bounded Title 9 remainder without publication', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_regular_title9_remaining_notes.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks one-use restored-member registry transactions without opening source', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_restored_member_registry.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks invented restored-member batch packets and independent exit receipts', () => {
  // Portable Linux CI tests use an invented in-memory ZIP. The isolated local
  // --namespace fixture is a separate required gate before any real rollout.
  for (const mode of ['-B', '-BO']) {
    for (const pattern of ['test_private_restored_batch_runner.py', 'test_private_restored_batch_outer.py']) {
      const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
        resolve('scripts/python'), '-p', pattern],
      { encoding: 'utf8', timeout: 8_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
      expect(result.error, result.stdout + result.stderr).toBeUndefined();
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
    }
  }
}, 35_000);

it('checks independently reviewed restored-member controls without source access', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_restored_batch_control_composer.py'],
    { encoding: 'utf8', timeout: 8_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 20_000);

it('checks acquisition-only composition without opening source or publishing', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_compose_release_acquisition.py'],
    { encoding: 'utf8', timeout: 8_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 20_000);

it('checks the opt-in neutral structural Notes AST without publication', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_neutral_notes_ast_oracle.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks the opt-in independent ET and candidate frame batch transport on invented members', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_neutral_notes_batch.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks one-shot retained Notes scope-purpose reservations without publisher source', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_retained_notes_registry.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks the bounded retained Notes launch contract and live continuations on invented inputs', () => {
  // The physical namespace fixture is explicitly opt-in, not a portable CI gate.
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_retained_notes_launch.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks retained chapter frame-pins and exact scope joins on invented inputs', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_retained_frame_pins.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
}, 25_000);

it('checks private derived collector alias and zero-dependency guards on invented files', () => {
  // The full managed ready-before-Node fixture is an independent opt-in gate.
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode,
      resolve('scripts/python/private_derived_collector_invented.py'),
      '--collector', resolve('scripts/python/private_derived_collector.py'),
      '--collector-sha', '69e844aba50b1f95feafa4b4082fcfe1968c7181313fef36792aa4fc354898da',
      '--alias-tests-only'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim().split('\n').map(line => JSON.parse(line))).toEqual([
      { case: 'approved-alias-chain', positive: 1, refused: 11 },
      { case: 'exact-approved-zero-dependency', positive: 1, refused: 6 },
    ]);
  }
}, 25_000);

it('checks bounded private Notes eight-route output custody on invented files', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_private_eight_route_output_adapter.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 4 tests\b/);
  }
}, 25_000);

it('groups exact private release coverage exceptions without admission', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_release_coverage_matrix.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 5 tests\b/);
  }
}, 25_000);

it('classifies independently reviewed singleton tranche exits without admission', () => {
  for (const mode of ['-B', '-BO']) {
    const result = spawnSync('python3', [mode, '-m', 'unittest', 'discover', '-s',
      resolve('scripts/python'), '-p', 'test_private_restored_tranche_report.py'],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 4 tests\b/);
  }
}, 25_000);

it('plans independently reviewed acquisition replacement without claims or execution', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_private_restored_replacement_planner.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 9 tests\b/);
  }
}, 25_000);

it('checks private documentary lost-lineage planning without source or claims', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_private_restored_documentary_recovery.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 14 tests\b/);
  }
}, 25_000);

it('checks opt-in publisher current-only method applicability without publication', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_release_coverage_applicability.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 12 tests\b/);
  }
}, 25_000);

it('checks opt-in replacement reservations in invented registries', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_private_restored_replacement_scan.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 9 tests\b/);
  }
}, 25_000);

it('checks invented-only serial tranche orchestration and stop/quarantine isolation', () => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/test_private_restored_tranche_orchestration.py"; ' +
    'sys.path.insert(0,root); sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/\bRan 11 tests\b/);
  }
}, 25_000);

it.each([
  ['test_private_restored_replacement_measurement.py', 3],
  ['test_uslm_fidelity_footnotes.py', 7],
  ['test_uslm_fidelity_operative_blanks.py', 4],
  ['test_private_owned_namespace_teardown.py', 10],
  ['test_regular_grouped_census.py', 8],
  ['test_release_coverage_renumbered_association.py', 7],
  ['test_private_stage_receipt_index.py', 8],
  ['test_private_qualification_queue.py', 5],
  ['test_private_pages_change_classifier.py', 4],
  ['test_pages_build_identity.py', 5],
  ['test_private_restored_replacement_runner.py', 3],
  ['test_private_audit_input_roster.py', 4],
  ['test_private_native_table_grid.py', 8],
  ['test_private_hosted_title_audit_seed.py', 10],
  ['test_private_hosted_title_audit_runner.py', 21],
  ['test_private_hosted_invented_ci_gate.py', 10],
  ['test_private_audit_validation_policy.py', 20],
  ['test_private_audit_validation_registry.py', 22],
  ['test_private_compact_local_owned_capture.py', 9],
  ['test_private_compact_t7_admission.py', 6],
  ['test_private_compact_owned_supervisor_adapter.py', 6],
  ['test_private_compact_t7_activation_preflight.py', 8],
  ['test_private_compact_owner_handoff.py', 6],
  ['test_private_compact_actual_owner_supervisor.py', 8],
  ['test_private_native_xhtml_grid.py', 5],
  ['test_private_nested_notes_reference.py', 5],
  ['test_private_native_nested_notes_extractor.py', 7],
  ['test_private_native_en_dash_identity.py', 5],
  ['test_private_multiple_adjacent_footnotes.py', 6],
] as const)('checks bounded source-free qualification fixtures in %s', (pattern, count) => {
  const root = resolve('scripts/python');
  const entry = 'import sys,runpy; root=sys.argv[1]; path=root+"/"+sys.argv[2]; ' +
    'sys.path[:0]=[root,root+"/../.."]; sys.argv=[path]; runpy.run_path(path,run_name="__main__")';
  for (const mode of ['-ISB', '-ISBO']) {
    const result = spawnSync('python3', [mode, '-c', entry, root, pattern],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(new RegExp('\\bRan ' + count + ' tests\\b'));
  }
}, 25_000);
