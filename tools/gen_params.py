#!/usr/bin/env python3
"""Generates data/params.json: the single parameter/machine table shared by the C++ engine and the UI.
Parameter layout follows the manual (chapter 11, appendix A): the order a page's parameters are listed in = knob A..H."""
import json, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'params.json')

def frange(a, b, s):
    v = a; r = []
    while v <= b + 1e-9: r.append(round(v, 4)); v += s
    return r
LEN = frange(0.125, 2, 0.0625) + frange(2.125, 4, 0.125) + frange(4.25, 8, 0.25) + frange(8.5, 16, 0.5) + frange(17, 32, 1) + frange(34, 64, 2) + frange(68, 128, 4)
LEN.append(-1)  # INF
RATE = [1/1, 1/2, 1/3, 1/4, 1/5, 1/6, 1/8, 1/12, 1/16, 1/20, 1/24, 1/32, 1/40, 1/48, 1/64, 1/80]
RATE_L = ['1/1','1/2','1/3','1/4','1/5','1/6','1/8','1/12','1/16','1/20','1/24','1/32','1/40','1/48','1/64','1/80']
MULT_L = ['1','2','4','8','16','32','64','128','256','512','1K','2K']
MULT = [{'m': 2**i, 'fix': 0} for i in range(12)] + [{'m': 2**i, 'fix': 1} for i in range(12)]
COND = ['---', 'PRE', '!PRE', 'NEI', '!NEI', '1ST', '!1ST', 'LST', '!LST']
AB = [(a, b) for b in range(2, 9) for a in range(1, b + 1)]
COND += ['%d:%d' % ab for ab in AB] + ['!%d:%d' % ab for ab in AB]
RATIO_C = [0.25, 0.5, 0.75, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
RATIO_A = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10, 11, 12, 13, 14, 15, 16]
RATIO_B = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
SCALES = [
 ['CHROMATIC',[0,1,2,3,4,5,6,7,8,9,10,11]],['IONIAN (MAJOR)',[0,2,4,5,7,9,11]],['DORIAN',[0,2,3,5,7,9,10]],['PHRYGIAN',[0,1,3,5,7,8,10]],
 ['LYDIAN',[0,2,4,6,7,9,11]],['MIXOLYDIAN',[0,2,4,5,7,9,10]],['AEOLIAN (MINOR)',[0,2,3,5,7,8,10]],['LOCRIAN',[0,1,3,5,6,8,10]],
 ['PENTATONIC MINOR',[0,3,5,7,10]],['PENTATONIC MAJOR',[0,2,4,7,9]],['MELODIC MINOR',[0,2,3,5,7,9,11]],['HARMONIC MINOR',[0,2,3,5,7,8,11]],
 ['WHOLE TONE',[0,2,4,6,8,10]],['BLUES',[0,3,5,6,7,10]],['COMBO MINOR',[0,2,3,5,7,8,9,11]],['PERSIAN',[0,1,4,5,6,8,11]],
 ['IWATO',[0,1,5,6,10]],['IN-SEN',[0,1,5,7,10]],['HIRAJOSHI',[0,2,3,7,8]],['PELOG',[0,1,3,7,8]],['PHRYGIAN DOMINANT',[0,1,4,5,7,8,10]],
 ['WHOLE-HALF DIMINISHED',[0,2,3,5,6,8,9,11]],['HALF-WHOLE DIMINISHED',[0,1,3,4,6,7,9,10]],['SPANISH',[0,1,3,4,5,6,8,10]],
 ['MAJOR LOCRIAN',[0,2,4,5,6,8,10]],['SUPER LOCRIAN',[0,1,3,4,6,8,10]],['DORIAN b2',[0,1,3,5,7,9,10]],['LYDIAN AUGMENTED',[0,2,4,6,8,9,11]],
 ['LYDIAN DOMINANT',[0,2,4,6,7,9,10]],['DOUBLE HARMONIC MAJOR',[0,1,4,5,7,8,11]],['LYDIAN #2 #6',[0,3,4,6,7,10,11]],['ULTRAPHRYGIAN',[0,1,3,4,7,8,9]],
 ['HUNGARIAN MINOR',[0,2,3,6,7,8,11]],['ORIENTAL',[0,1,4,5,6,9,10]],['IONIAN #2 #5',[0,3,4,5,8,9,11]],['LOCRIAN bb3 bb7',[0,1,2,5,6,8,9]]]
CHORDS = [['MAJ',[0,4,7]],['MIN',[0,3,7]],['SUS2',[0,2,7]],['SUS4',[0,5,7]],['7TH',[0,4,7,10]],['MIN7',[0,3,7,10]],['MAJ7',[0,4,7,11]],['DIM',[0,3,6]],
          ['AUG',[0,4,8]],['DIM7',[0,3,6,9]],['6TH',[0,4,7,9]],['MIN6',[0,3,7,9]],['ADD9',[0,4,7,14]],['9TH',[0,4,7,10,14]],['MIN9',[0,3,7,10,14]],['5TH',[0,7]]]
SHAPES = [['1-3',[0,2]],['1-5',[0,4]],['1-3-5',[0,2,4]],['1-3-7',[0,2,6]],['1-3-5-7',[0,2,4,6]],['1-3-5-7-9',[0,2,4,6,8]],['1-4-5',[0,3,4]],['1-2-5',[0,1,4]]]

def P(k, l, mn, mx, df, f='n', **kw):
    d = {'k': k, 'l': l, 'min': mn, 'max': mx, 'def': df, 'f': f}; d.update(kw); return d
def E(k, l, opts, df=0, f='e', **kw): return P(k, l, 0, len(opts) - 1, df, f, opts=opts, **kw)
NONE = None

# ---- pages common to audio tracks (11.2 - 11.11) ----
TRIG1 = [P('note','NOTE',0,127,60,'note'), P('vel','VEL',1,127,100), P('len','LEN',0,len(LEN)-1,LEN.index(1),'len'), P('prob','PROB',0,100,100,'pct'),
         E('lfot','LFO.T',['OFF','ON'],1), E('fltt','FLT.T',['OFF','ON'],1), E('fill','FILL',['---','ON','OFF'],0), E('cond','COND',COND,0)]
TRIG2 = [E('rtrg','RTRG',['OFF','ON'],0), P('vfad','VFAD',-64,64,0,'b'), P('rlen','LEN',0,len(LEN)-1,LEN.index(1),'len'), E('rate','RATE',RATE_L,8),
         P('ptim','PTIM',0,127,0), E('port','PORT',['OFF','ON'],0), NONE, NONE]
FLTR2 = [P('fdel','DEL',0,127,0), P('fkey','KEY.T',0,127,0), P('fbase','BASE',0,127,0), P('fwid','WDTH',0,127,127),
         E('fbwrt','BW.RT',['PRE','POST'],1), E('frst','RSET',['OFF','ON'],1), NONE, NONE]
AMP = [P('aatk','ATK',0,127,0), P('ahold','HOLD',0,127,127,'hold'), P('adec','DEC',0,127,64,'inf127'), P('asus','SUS',0,127,100), P('arel','REL',0,127,40),
       E('arst','RSET',['OFF','ON'],1), E('amode','MODE',['AHD','ADSR'],1), P('apan','PAN',-64,63,0,'pan'), P('avol','VOL',0,127,100)]
FX = [P('br','BR',0,127,0,'bits'), P('over','OVER',0,127,0), P('srr','SRR',0,127,0), E('srrt','SR.RT',['PRE','POST'],0),
      P('dels','DEL',0,127,0), P('revs','REV',0,127,0), P('chrs','CHR',0,127,0), E('odrt','OD.RT',['PRE','POST'],0)]
WAVES = ['TRI','SINE','SQR','SAW','EXPO','RAMP','RAND']
LMODE = ['FREE','TRIG','HOLD','ONE','HALF']
def LFO(n):
    p = 'l%d' % n
    return [P(p+'spd','SPD',-64,63,32,'b'), P(p+'mul','MULT',0,23,2,'mult'), P(p+'fade','FADE',-64,63,0,'b'), P(p+'dest','DEST',0,0,0,'dest'),
            E(p+'wave','WAVE',WAVES,0), P(p+'sph','SPH',0,127,0), E(p+'mode','MODE',LMODE,0), P(p+'dep','DEP',-64,63,0,'b', step=1)]

# ---- SYN machines (appendix A.2); keys s0..s31 = page*8 + knob ----
HARMW = ['SIN','TRI','SAW','SQR','PLS','SAW2','SQR2','BELL','ORGN','HOLW','FORM','NOIS']
def rlist(l): return ['%g' % x for x in l]
FMTONE = [
 [E('s0','ALGO',[str(i) for i in range(1,9)],0), E('s1','RATIO C',rlist(RATIO_C),3,f='ratio'), E('s2','RATIO A',rlist(RATIO_A),3,f='ratio'),
  P('s3','RATIO B',0,len(RATIO_B)**2-1,RATIO_B.index(1)*len(RATIO_B)+RATIO_B.index(2),'ratioB'), P('s4','HARM',-26,26,0,'b',step=0.25), P('s5','DTUN',0,127,0),
  P('s6','FDBK',0,127,0), P('s7','MIX',-64,63,-64,'b')],
 [P('s8','ATK',0,127,0), P('s9','DEC',0,127,48), P('s10','END',0,127,0), P('s11','LEV',0,127,40), P('s12','ATK',0,127,0), P('s13','DEC',0,127,40), P('s14','END',0,127,0), P('s15','LEV',0,127,0)],
 [P('s16','ADEL',0,127,0), E('s17','ATRG',['OFF','ON'],1), E('s18','ARST',['OFF','ON'],1), E('s19','PHRT',['OFF','ALL','C','A+B','A+B2'],1),
  P('s20','BDEL',0,127,0), E('s21','BTRG',['OFF','ON'],1), E('s22','BRST',['OFF','ON'],1), NONE],
 [P('s24','OFS C',-1,1,0,'f3',step=0.001), P('s25','OFS A',-1,1,0,'f3',step=0.001), P('s26','OFS B1',-1,1,0,'f3',step=0.001), P('s27','OFS B2',-1,1,0,'f3',step=0.001),
  P('s28','KEYT A',0,127,0), P('s29','KEYT B1',0,127,0), P('s30','KEYT B2',0,127,0), NONE]]
TRANS = ['OFF','CLIK','TICK','POP','SNAP','ZAP','THMP','HISS','METL']
FMDRUM = [
 [P('s0','TUNE',-64,63,0,'b'), P('s1','STIM',0,127,30), P('s2','SDEP',0,127,24), E('s3','ALGO',[str(i) for i in range(1,8)],0),
  E('s4','OP.C',HARMW,0), E('s5','OP.AB',HARMW,0), P('s6','FDBK',0,127,0), P('s7','FOLD',0,127,0)],
 [E('s8','RATIO',rlist(RATIO_A),7,f='ratio'), P('s9','DEC',0,127,30), P('s10','END',0,127,0), P('s11','MOD',0,127,20),
  E('s12','RATIO',rlist(RATIO_A),3,f='ratio'), P('s13','DEC',0,127,20), P('s14','END',0,127,0), P('s15','MOD',0,127,0)],
 [P('s16','HOLD',0,127,0), P('s17','DEC',0,127,50,'inf127'), P('s18','PH.C',0,91,0,'deg'), P('s19','LEV',0,127,110),
  E('s20','NRST',['OFF','ON'],0), E('s21','NRM',['OFF','ON'],0), NONE, NONE],
 [P('s24','NHLD',0,127,0), P('s25','NDEC',0,127,30,'inf127'), E('s26','TRAN',TRANS,1), P('s27','TLEV',0,127,40),
  P('s28','BASE',0,127,0), P('s29','WDTH',0,127,127), P('s30','GRAN',0,127,0), P('s31','NLEV',0,127,0)]]
WAVETONE = [
 [P('s0','TUN1',-60,60,0,'b'), P('s1','WAV1',0,127,64), P('s2','PD1',0,127,0), P('s3','LEV1',0,127,100),
  P('s4','TUN2',-60,60,0,'b'), P('s5','WAV2',0,127,64), P('s6','PD2',0,127,0), P('s7','LEV2',0,127,0)],
 [P('s8','OFS1',-64,63,0,'b'), E('s9','TBL1',['PRIM','HARM'],0), E('s10','MOD',['OFF','RING','RINGF','SYNC'],0), E('s11','RSET',['OFF','ON','RAND'],1),
  P('s12','OFS2',-64,63,0,'b'), E('s13','TBL2',['PRIM','HARM'],0), P('s14','DRIF',0,127,0), NONE],
 [P('s16','ATK',0,127,0), P('s17','HOLD',0,127,10,'hold'), P('s18','DEC',0,127,30,'inf127'), P('s19','NLEV',0,127,0),
  P('s20','BASE',0,127,0), P('s21','WDTH',0,127,127), E('s22','TYPE',['GRAIN','TUNED','S&H'],0), P('s23','CHAR',0,127,0)]]
SWW = ['SIN','TRI','SAW','SQR','PLS','SSAW','HSAW','FORM']
SWARMER = [[P('s0','TUNE',-60,60,0,'b'), E('s1','SWRM',SWW,2), P('s2','DET',0,127,40), P('s3','MIX',0,127,90),
            E('s4','M.OCT',['0','-1','-2'],0), E('s5','MAIN',SWW,2), P('s6','ANIM',0,127,20), P('s7','N.MOD',0,127,0)]]
OFFV = lambda k, l, mn, mx, f='offn': P(k, l, mn - 1, mx, mn - 1, f)
MIDISYN = [P('s0','CHAN',0,16,1,'chan'), OFFV('s1','BANK',0,127), OFFV('s2','SBNK',0,127), OFFV('s3','PROG',0,127),
           P('s4','PB',-65,63,-65,'offb'), OFFV('s5','AT',0,127), OFFV('s6','MW',0,127), OFFV('s7','BC',0,127)]
MIDIV1 = [OFFV('mv%d' % i, 'VAL%d' % i, 0, 127) for i in range(1, 9)]
MIDIC1 = [P('mc%d' % i, 'SEL%d' % i, 0, 127, [7,1,10,11,71,74,73,72][i-1], 'cc') for i in range(1, 9)]
MIDIV2 = [OFFV('mv%d' % i, 'VAL%d' % i, 0, 127) for i in range(9, 17)]
MIDIC2 = [P('mc%d' % i, 'SEL%d' % i, 0, 127, [5,12,13,16,17,18,19,20][i-9], 'cc') for i in range(9, 17)]
MIDITRIG1 = [TRIG1[0], TRIG1[1], TRIG1[2], TRIG1[3], TRIG1[4], TRIG1[6], TRIG1[7], NONE]

# ---- FLTR machines (appendix A.3): knobs A-D envelope, E FREQ, F/G machine dependent, H ENV ----
FENV = [P('fatk','ATK',0,127,0), P('fdec','DEC',0,127,64), P('fsus','SUS',0,127,127), P('frel','REL',0,127,64)]
FILTERS = {
 'multi':  {'name':'MULTI-MODE','short':'MULT','E':P('ffrq','FREQ',0,127,127),'F':P('fF','RESO',0,127,0),'G':P('fG','TYPE',0,127,0,'ftype')},
 'lp4':    {'name':'LOWPASS 4','short':'LP4','E':P('ffrq','FREQ',0,127,127),'F':P('fF','RESO',0,127,0),'G':None},
 'legacy': {'name':'LEGACY LP/HP','short':'LGCY','E':P('ffrq','FREQ',0,127,127),'F':P('fF','RESO',0,127,0),'G':E('fG','TYPE',['LP','HP'],0)},
 'combm':  {'name':'COMB-','short':'CMB-','E':P('ffrq','FREQ',0,127,64),'F':P('fF','FDBK',0,127,64),'G':P('fG','LPF',0,127,127)},
 'combp':  {'name':'COMB+','short':'CMB+','E':P('ffrq','FREQ',0,127,64),'F':P('fF','FDBK',0,127,64),'G':P('fG','LPF',0,127,127)},
 'eq':     {'name':'EQUALIZER','short':'EQ','E':P('ffrq','FREQ',0,127,64),'F':P('fF','GAIN',-64,63,0,'b'),'G':P('fG','Q',0,127,64)}}
FENVD = P('fenv','ENV',-64,63,0,'b')

# ---- send FX and mixer (chapter 12); 'lvl' = the parameter the LEVEL/DATA knob sets on that page ----
SNDFX = [
 {'name':'DELAY','lvl':'dmix','knobs':[P('dtim','TIME',1,128,32,'dtime'), E('dpp','X',['OFF','ON'],0), P('dwid','WID',-64,63,63,'b'), P('dfb','FDBK',0,127,48),
   P('dhpf','HPF',0,127,0), P('dlpf','LPF',0,127,127), P('drev','REV',0,127,0), NONE]},
 {'name':'REVERB','lvl':'rmix','knobs':[P('rpre','PRE',0,127,8), P('rdec','DEC',0,127,72), P('rfrq','FREQ',0,127,90), P('rgan','GAIN',0,127,90),
   P('rhpf','HPF',0,127,16), P('rlpf','LPF',0,127,127), NONE, NONE]},
 {'name':'CHORUS','lvl':'cmix','knobs':[P('cdep','DPTH',0,127,64), P('cspd','SPD',0,127,24), P('chpf','HPF',0,127,10), P('cwid','WDTH',0,127,127),
   P('cdel','DEL',0,127,0), P('crev','REV',0,127,0), NONE, NONE]}]
CATK = ['0.03','0.1','0.3','1','3','10','30']
CREL = ['0.1','0.2','0.4','0.6','1','2','A1','A2']
CRAT = ['1.50','2.00','3.00','4.00','6.00','8.00','16.0','20.0']
SCS = ['COMP','!COMP'] + ['TRK%d' % i for i in range(1, 17)] + ['IN LR','IN L','IN R']
MIXER = [
 {'name':'COMPRESSOR','lvl':'pvol','knobs':[P('cthr','THR',0,127,127), E('catk','ATK',CATK,3), E('crel','REL',CREL,3), P('cmup','MUP',0,127,0,'db'),
   E('crat','RAT',CRAT,1), E('cscs','SCS',SCS,0), P('cscf','SCF',-64,63,0,'b'), P('ccmx','MIX',0,127,127)]},
 {'name':'INT MIXER 1-8','lvl':'pvol','knobs':[P('tl%d' % i,'T%d' % (i+1),0,127,100) for i in range(8)]},
 {'name':'INT MIXER 9-16','lvl':'pvol','knobs':[P('tl%d' % i,'T%d' % (i+1),0,127,100) for i in range(8,16)]},
 {'name':'FX MIXER','lvl':'pvol','knobs':[P('dmix','DEL',0,127,100), P('rmix','REV',0,127,100), P('cmix','CHR',0,127,100), P('movd','MOVD',0,127,0), NONE, NONE, NONE, NONE]},
 {'name':'EXTERNAL MIXER','lvl':'pvol','knobs':[P('inl','IN LR',0,127,0), E('dual','DUAL',['OFF','ON'],0), P('inbal','BAL',-64,63,0,'b'), NONE, P('indel','DEL',0,127,0), P('inrev','REV',0,127,0), P('incho','CHO',0,127,0), NONE]}]
# extra kit-level parameters not on a knob page but saved with the kit
KITX = [P('pvol','VOL',0,127,100), P('inlL','IN L',0,127,0), P('inlR','IN R',0,127,0), P('inpanL','PAN',-64,63,-64,'pan'), P('inpanR','PAN',-64,63,63,'pan'),
        P('indelL','DEL',0,127,0), P('indelR','DEL',0,127,0), P('inrevL','REV',0,127,0), P('inrevR','REV',0,127,0), P('inchoL','CHO',0,127,0), P('inchoR','CHO',0,127,0)]

# ---- LFO destinations (appendix D) ----
def dest_audio():
    d = [['---', None]]
    for n, nm in ((1, 'LFO1'), (2, 'LFO2')):
        for k, l in (('spd','Speed'),('mul','Multiplier'),('fade','Fade In/Out'),('wave','Waveform'),('sph','Start Phase'),('mode','Trig Mode'),('dep','Depth')):
            d.append(['%s %s' % (nm, l), 'l%d%s' % (n, k)])
    for pg in range(4):
        for kn in 'ABCDEFGH':
            d.append(['SYN %s%d' % (kn, pg + 1), 's%d' % (pg * 8 + 'ABCDEFGH'.index(kn))])
    for l, k in (('Attack','fatk'),('Decay','fdec'),('Sustain','fsus'),('Release','frel'),('Frequency','ffrq'),('Knob F','fF'),('Knob G','fG'),('Env Depth','fenv'),
                 ('Env Delay','fdel'),('Key Track','fkey'),('Base','fbase'),('Width','fwid'),('Env Reset','frst')):
        d.append(['FLTR ' + l, k])
    for l, k in (('Attack','aatk'),('Hold','ahold'),('Decay','adec'),('Sustain','asus'),('Release','arel'),('Pan','apan'),('Volume','avol')):
        d.append(['AMP ' + l, k])
    for l, k in (('Delay Send','dels'),('Reverb Send','revs'),('Chorus Send','chrs'),('Bit Red.','br'),('SRR','srr'),('SRR Routing','srrt'),('Overdrive','over')):
        d.append(['FX ' + l, k])
    return d
def dest_midi():
    d = [['---', None]]
    for k, l in (('spd','Speed'),('mul','Multiplier'),('fade','Fade In/Out'),('wave','Waveform'),('sph','Start Phase'),('mode','Trig Mode'),('dep','Depth')):
        d.append(['LFO1 ' + l, 'l1' + k])
    for l, k in (('Pitch Bend','s4'),('Aftertouch','s5'),('Mod Wheel','s6'),('Breath Ctrl','s7')):
        d.append(['SYN ' + l, k])
    for i in range(1, 17): d.append(['CC%d Value' % i, 'mv%d' % i])
    return d

out = {
 'version': 1, 'lenTable': LEN, 'rate': RATE, 'rateL': RATE_L, 'mult': MULT, 'multL': MULT_L, 'cond': COND, 'ratioC': RATIO_C, 'ratioA': RATIO_A, 'ratioB': RATIO_B,
 'scales': SCALES, 'chords': CHORDS, 'shapes': SHAPES, 'lfoWaves': WAVES, 'lfoModes': LMODE, 'harmWaves': HARMW, 'swarmWaves': SWW, 'transients': TRANS,
 'trig': [TRIG1, TRIG2], 'midiTrig': [MIDITRIG1, TRIG2[:0] + [NONE]*8],
 'fenv': FENV, 'fenvDepth': FENVD, 'fltr2': FLTR2, 'filters': FILTERS, 'amp': AMP, 'fx': FX, 'lfo': [LFO(1), LFO(2), LFO(3)],
 'machines': {
   'fmtone':   {'name':'FM TONE','short':'FMTN','pages':FMTONE},
   'fmdrum':   {'name':'FM DRUM','short':'FMDR','pages':FMDRUM},
   'wavetone': {'name':'WAVETONE','short':'WVTN','pages':WAVETONE},
   'swarmer':  {'name':'SWARMER','short':'SWRM','pages':SWARMER},
   'midi':     {'name':'MIDI','short':'MIDI','pages':[MIDISYN],'fltr':[MIDIV1, MIDIC1],'amp':[MIDIV2, MIDIC2]}},
 'sendfx': SNDFX, 'mixer': MIXER, 'kitx': KITX, 'catk': [0.03,0.1,0.3,1,3,10,30], 'crel': [0.1,0.2,0.4,0.6,1,2,-1,-2], 'crat': [1.5,2,3,4,6,8,16,20],
 'dest': {'audio': dest_audio(), 'midi': dest_midi()},
}
with open(OUT, 'w') as f: json.dump(out, f, separators=(',', ':'))
print('wrote', OUT, os.path.getsize(OUT), 'bytes; len table', len(LEN), 'conds', len(COND), 'dest', len(out['dest']['audio']))
import shutil
shutil.copyfile(OUT, os.path.join(os.path.dirname(__file__), '..', 'web', 'params.json'))   # the browser build fetches it next to index.html
