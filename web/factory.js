// Tetraphon — factory presets and the demo project (original sounds made for this app).
'use strict';
function P(name, tags, m, f, p, su, arp) { const s = newSound(m, f); s.name = name; s.tags = tags; Object.assign(s.p, p); if (su) Object.assign(s.su, su); if (arp) Object.assign(s.arp, arp); return s; }
function factoryPresets() {
  const L = [
    // FM TONE
    P('GLASS KEYS', ['KEYS', 'BELL'], 'fmtone', 'multi', { s0: 1, s1: 3, s2: 13, s3: 71, s7: -20, s9: 60, s11: 70, s13: 40, s15: 30, adec: 80, asus: 40, arel: 60, ffrq: 110, revs: 40, dels: 20 }),
    P('ROUND BASS', ['BASS'], 'fmtone', 'lp4', { s0: 0, s1: 3, s2: 3, s3: 71, s6: 30, s7: -50, s9: 40, s11: 50, ffrq: 70, fF: 30, fenv: 25, fdec: 50, adec: 70, asus: 90, arel: 20 }, { play: 2, oct: -1 }),
    P('EPIANO TINE', ['KEYS'], 'fmtone', 'multi', { s0: 4, s1: 3, s2: 3, s3: 120, s7: -30, s9: 70, s11: 55, s13: 25, s15: 70, adec: 90, asus: 30, arel: 60, chrs: 40, revs: 25 }),
    P('BRASS STAB', ['LEAD', 'CHORD'], 'fmtone', 'multi', { s0: 2, s1: 3, s2: 3, s3: 71, s6: 60, s7: 0, s8: 15, s9: 50, s10: 60, s11: 90, ffrq: 80, fenv: 30, fatk: 10, fdec: 60, aatk: 8, adec: 60, asus: 80, arel: 30 }),
    P('SOFT PAD', ['PAD', 'EVOLVE'], 'fmtone', 'lp4', { s0: 5, s1: 3, s2: 7, s3: 71, s5: 30, s7: -10, s8: 60, s9: 100, s10: 80, s11: 60, aatk: 70, adec: 100, asus: 110, arel: 90, ffrq: 85, chrs: 80, revs: 70, l1dest: 21, l1dep: 12, l1spd: 8 }),
    P('BELL TREE', ['BELL', 'FX'], 'fmtone', 'eq', { s0: 6, s1: 4, s2: 19, s3: 300, s7: 20, s9: 80, s11: 90, s13: 90, s15: 80, adec: 100, asus: 0, arel: 90, revs: 70, dels: 40, amode: 1 }),
    P('METAL PLUCK', ['PLUCK'], 'fmtone', 'multi', { s0: 3, s1: 3, s2: 9, s3: 200, s6: 40, s7: -5, s9: 30, s11: 80, adec: 40, asus: 0, arel: 30, dels: 35 }),
    P('WOOD MALLET', ['PERC', 'PLUCK'], 'fmtone', 'multi', { s0: 1, s1: 3, s2: 11, s3: 50, s7: -40, s9: 20, s11: 60, adec: 35, asus: 0, arel: 25, revs: 30 }),
    P('ACID FM', ['BASS', 'LEAD'], 'fmtone', 'legacy', { s0: 0, s1: 3, s2: 7, s3: 71, s6: 80, s7: -10, s9: 35, s11: 70, ffrq: 50, fF: 90, fenv: 40, fdec: 40, adec: 50, asus: 70, arel: 15 }, { play: 3, pt: 0 }),
    P('SPACE LEAD', ['LEAD'], 'fmtone', 'multi', { s0: 2, s1: 3, s2: 3, s3: 72, s5: 20, s6: 40, s7: -5, s11: 70, aatk: 10, asus: 100, arel: 50, dels: 50, revs: 50, l1dest: 15, l1spd: 30, l1dep: 4 }, { play: 2 }),
    // FM DRUM
    P('DEEP KICK', ['DRUM', 'KICK'], 'fmdrum', 'multi', { s0: -30, s1: 35, s2: 50, s3: 0, s9: 40, s11: 10, s17: 55, s19: 120, s27: 50, s26: 1 }),
    P('PUNCH KICK', ['DRUM', 'KICK'], 'fmdrum', 'multi', { s0: -22, s1: 22, s2: 70, s3: 1, s6: 20, s9: 25, s11: 30, s17: 40, s19: 120, s27: 70, s26: 2, s7: 10 }),
    P('TIGHT SNARE', ['DRUM', 'SNARE'], 'fmdrum', 'multi', { s0: 5, s1: 15, s2: 30, s3: 5, s9: 25, s11: 30, s17: 25, s19: 80, s25: 45, s31: 100, s29: 100, s28: 30, s26: 3, s27: 50 }),
    P('NOISY CLAP', ['DRUM', 'PERC'], 'fmdrum', 'multi', { s0: 10, s1: 5, s2: 10, s3: 6, s17: 10, s19: 30, s25: 40, s31: 120, s28: 50, s29: 60, s30: 70, revs: 30 }),
    P('CLOSED HAT', ['DRUM', 'HIHAT'], 'fmdrum', 'multi', { s0: 50, s3: 2, s4: 6, s5: 9, s6: 90, s8: 23, s9: 10, s11: 120, s17: 8, s19: 60, s25: 10, s31: 90, s28: 100, s29: 40 }),
    P('OPEN HAT', ['DRUM', 'HIHAT'], 'fmdrum', 'multi', { s0: 50, s3: 2, s4: 6, s5: 9, s6: 90, s8: 23, s9: 40, s11: 120, s17: 40, s19: 60, s25: 45, s31: 90, s28: 100, s29: 40 }),
    P('FM TOM', ['DRUM', 'PERC'], 'fmdrum', 'multi', { s0: -8, s1: 40, s2: 30, s3: 0, s9: 30, s11: 20, s17: 45, s19: 110 }),
    P('RIM SHOT', ['DRUM', 'PERC'], 'fmdrum', 'multi', { s0: 30, s1: 4, s2: 20, s3: 3, s9: 8, s11: 80, s17: 8, s19: 100, s26: 4, s27: 80 }),
    P('COWBELL', ['PERC', 'BELL'], 'fmdrum', 'multi', { s0: 18, s3: 4, s8: 11, s9: 30, s11: 70, s17: 30, s19: 90 }),
    // WAVETONE
    P('WARM SAW', ['LEAD', 'BASS'], 'wavetone', 'lp4', { s1: 100, s3: 100, s4: 7, s5: 100, s7: 80, s14: 20, ffrq: 75, fF: 20, fenv: 20, fdec: 60, adec: 60, asus: 90 }),
    P('PWM STRINGS', ['PAD'], 'wavetone', 'multi', { s1: 30, s2: 60, s3: 90, s4: 0, s5: 34, s6: 50, s7: 80, s14: 40, aatk: 60, asus: 110, arel: 80, chrs: 90, revs: 60, l1dest: 18, l1spd: 10, l1dep: 20 }),
    P('HOLLOW SQUARE', ['LEAD'], 'wavetone', 'multi', { s1: 64, s2: 20, s3: 100, s7: 0, ffrq: 100, dels: 30 }),
    P('SUB BASS', ['BASS'], 'wavetone', 'lp4', { s1: 0, s3: 110, s4: -12, s7: 60, ffrq: 50, adec: 60, asus: 100, arel: 15 }, { play: 2, oct: -1 }),
    P('NOISE SWEEP', ['FX', 'NOISE'], 'wavetone', 'multi', { s3: 0, s19: 120, s16: 60, s17: 60, s18: 90, fG: 40, ffrq: 30, fenv: 60, fatk: 80, fdec: 90, revs: 80 }),
    P('SYNC LEAD', ['LEAD'], 'wavetone', 'multi', { s1: 110, s2: 90, s3: 100, s5: 110, s7: 50, s4: 12, s10: 2, ffrq: 105, dels: 25 }),
    // SWARMER
    P('SWARM PAD', ['PAD', 'EVOLVE'], 'swarmer', 'lp4', { s2: 60, s3: 100, s6: 40, aatk: 80, asus: 110, arel: 90, ffrq: 80, revs: 80, chrs: 50 }),
    P('SUPER CHORD', ['CHORD', 'PAD'], 'swarmer', 'multi', { s1: 3, s2: 50, s3: 110, s5: 3, aatk: 10, adec: 80, asus: 90, arel: 60, revs: 50 }),
    P('BUZZ BASS', ['BASS'], 'swarmer', 'legacy', { s1: 1, s2: 20, s3: 70, s4: 1, ffrq: 60, fF: 60, fenv: 30, fdec: 45, asus: 90 }, { play: 2, oct: -1 }),
    P('DRONE CLOUD', ['FX', 'EVOLVE'], 'swarmer', 'combp', { s1: 6, s2: 110, s3: 100, s6: 90, s7: 40, aatk: 90, asus: 120, arel: 110, revs: 100, dels: 50 }),
    // ARP
    P('ARP BLIP', ['ARP', 'PLUCK'], 'fmtone', 'multi', { s0: 1, s1: 3, s2: 7, s3: 71, s7: -30, s9: 25, s11: 60, adec: 30, asus: 0, dels: 50 }, null, { m: 2, spd: 8, rng: 2, nl: 7 }),
    // MIDI
    P('MIDI CH 1', ['KEYS'], 'midi', 'multi', { s0: 1 }),
  ];
  return L;
}
function demoProject() {
  const J2 = newProject(); J2.name = 'DEMO'; J2.bpm = 118;
  const F = factoryPresets(), by = n => deep(F.find(s => s.name === n));
  const A = newPattern(); A.name = 'GROOVE'; A.empty = false;
  const kitList = ['DEEP KICK', 'TIGHT SNARE', 'CLOSED HAT', 'OPEN HAT', 'ROUND BASS', 'EPIANO TINE', 'SOFT PAD', 'SPACE LEAD', 'NOISY CLAP', 'FM TOM', 'ARP BLIP', 'BELL TREE', 'SWARM PAD', 'WARM SAW', 'COWBELL', 'MIDI CH 1'];
  A.kit.tr = kitList.map(by); A.kit.name = 'DEMO KIT';
  A.kit.lvl = [110, 95, 80, 70, 100, 80, 70, 80, 80, 80, 75, 70, 70, 80, 70, 100];
  const put = (t, steps, l) => steps.forEach(i => A.tr[t].s[i] = { y: 1, l: Object.assign({}, l || {}) });
  put(0, [0, 4, 8, 12]); put(1, [4, 12]); put(2, [0, 2, 4, 6, 8, 10, 12, 14]); A.tr[2].s[14].l.prob = 60; put(3, [6]); A.tr[3].s[6].l.cond = 9;
  A.tr[2].s[10] = { y: 1, l: { rtrg: 1, rate: 11, rlen: 14, vfad: -20 } };
  const bass = [[0, 36], [3, 36], [6, 43], [8, 41], [11, 41], [14, 39]]; bass.forEach(([i, n]) => A.tr[4].s[i] = { y: 1, l: { note: n, len: 6 } });
  A.tr[4].s[6].l.ffrq = 95;
  A.tr[5].s[0] = { y: 1, l: { len: 30 }, n: [[60, 90, 30, 0], [63, 80, 30, 0], [67, 80, 30, 0], [70, 70, 30, 0]] };
  A.tr[5].s[8] = { y: 1, l: { len: 30 }, n: [[58, 90, 30, 0], [62, 80, 30, 0], [65, 80, 30, 0], [68, 70, 30, 0]] };
  A.tr[6].s[0] = { y: 1, l: { len: 62, note: 48 } };
  [[2, 72], [5, 75], [7, 79], [10, 77], [13, 75]].forEach(([i, n]) => A.tr[7].s[i] = { y: 1, l: { note: n, len: 4, prob: 75 } });
  A.tr[7].tp.cond = 9;
  A.tr[10].s[8] = { y: 1, l: { len: 30 }, n: [[60, 90, 30, 0], [67, 80, 30, 0]] };
  A.tr[10].tp.cond = 10;
  A.tr[8].s[12] = { y: 1, l: { fill: 1 } }; A.tr[9].s[13] = { y: 1, l: { fill: 1, note: 55 } }; A.tr[9].s[15] = { y: 1, l: { fill: 1, note: 50 } };
  A.kit.k.dtim = 48; A.kit.k.dfb = 60; A.kit.k.rdec = 90; A.kit.k.cthr = 90; A.kit.k.crat = 2; A.kit.k.cmup = 20;
  J2.pats[0] = A;
  const B = deep(A); B.name = 'BREAK'; B.tr[0].s = { 0: { y: 1, l: {} }, 10: { y: 1, l: {} } }; B.tr[1].s = { 12: { y: 1, l: {} } }; B.tr[2].euc = [1, 5, 3, 0, 2, 0, 0]; J2.pats[1] = B;
  J2.songs[0] = { name: 'DEMO SONG', loop: 1, rows: [{ p: 0, n: 2, len: 0, bpm: 0, lab: 2, mute: null }, { p: 1, n: 1, len: 0, bpm: 0, lab: 5, mute: null }] };
  J2.pool[0] = by('GLASS KEYS'); J2.pool[1] = by('PUNCH KICK'); J2.pool[2] = by('BELL TREE');
  return J2;
}
