// Pulls the pure scanner logic out of public/index.html so the shipped file is what gets tested.
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../public/scanner.html', import.meta.url), 'utf8');
const src = html.split('/* ===== LOGIC-START (pure; unit-tested) ===== */')[1].split('/* ===== LOGIC-END ===== */')[0];
export const logic = new Function(src + '\nreturn {scanText,overallScore,levelOf,isSpike,keyScore,DETECTORS,NAME_RULES};')();
