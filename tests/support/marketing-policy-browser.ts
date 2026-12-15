import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as identity from '../../lib/journey-identity';
import * as measurement from '../../lib/wedding/measurement';
import { sanitizeUrlOrPath } from '../../lib/telemetry-schema';

export function policyHarness(win: any, env: any = {}, referrer = 'https://search.example/results?q=private') {
  const exports: any = {};
  const nav = { globalPrivacyControl: false };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/marketing-policy.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, window: win, navigator: nav, document: { referrer }, URL, URLSearchParams, process: { env },
    require: (name: string) => (({ './journey-identity': identity, './wedding/measurement': measurement, './telemetry-schema': { sanitizeUrlOrPath } } as Record<string, unknown>)[name]),
  });
  return { policy: exports, nav };
}
