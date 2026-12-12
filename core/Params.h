// Tetraphon — compile-time parameter indices. Names match data/params.json keys; ranges and defaults come from that file.
#pragma once
#include <string>

namespace tp {

// Track sound parameters (one preset). Trig page values live in the pattern track but share the index space.
#define TP_TRACK_PARAMS(X) \
    X(note) X(vel) X(len) X(prob) X(lfot) X(fltt) X(fill) X(cond) \
    X(rtrg) X(vfad) X(rlen) X(rate) X(ptim) X(port) \
    X(s0) X(s1) X(s2) X(s3) X(s4) X(s5) X(s6) X(s7) X(s8) X(s9) X(s10) X(s11) X(s12) X(s13) X(s14) X(s15) \
    X(s16) X(s17) X(s18) X(s19) X(s20) X(s21) X(s22) X(s23) X(s24) X(s25) X(s26) X(s27) X(s28) X(s29) X(s30) X(s31) \
    X(fatk) X(fdec) X(fsus) X(frel) X(ffrq) X(fF) X(fG) X(fenv) X(fdel) X(fkey) X(fbase) X(fwid) X(fbwrt) X(frst) \
    X(aatk) X(ahold) X(adec) X(asus) X(arel) X(arst) X(amode) X(apan) X(avol) \
    X(br) X(over) X(srr) X(srrt) X(dels) X(revs) X(chrs) X(odrt) \
    X(l1spd) X(l1mul) X(l1fade) X(l1dest) X(l1wave) X(l1sph) X(l1mode) X(l1dep) \
    X(l2spd) X(l2mul) X(l2fade) X(l2dest) X(l2wave) X(l2sph) X(l2mode) X(l2dep) \
    X(l3spd) X(l3mul) X(l3fade) X(l3dest) X(l3wave) X(l3sph) X(l3mode) X(l3dep) \
    X(mv1) X(mv2) X(mv3) X(mv4) X(mv5) X(mv6) X(mv7) X(mv8) X(mv9) X(mv10) X(mv11) X(mv12) X(mv13) X(mv14) X(mv15) X(mv16) \
    X(mc1) X(mc2) X(mc3) X(mc4) X(mc5) X(mc6) X(mc7) X(mc8) X(mc9) X(mc10) X(mc11) X(mc12) X(mc13) X(mc14) X(mc15) X(mc16)

// Kit-level parameters (send FX, mixer, compressor, external input)
#define TP_KIT_PARAMS(X) \
    X(dtim) X(dpp) X(dwid) X(dfb) X(dhpf) X(dlpf) X(drev) X(dmix) \
    X(rpre) X(rdec) X(rfrq) X(rgan) X(rhpf) X(rlpf) X(rmix) \
    X(cdep) X(cspd) X(chpf) X(cwid) X(cdel) X(crev) X(cmix) \
    X(cthr) X(catk) X(crel) X(cmup) X(crat) X(cscs) X(cscf) X(ccmx) X(pvol) X(movd) \
    X(inl) X(dual) X(inbal) X(indel) X(inrev) X(incho) \
    X(inlL) X(inlR) X(inpanL) X(inpanR) X(indelL) X(indelR) X(inrevL) X(inrevR) X(inchoL) X(inchoR)

enum P : int {
#define TPX(n) P_##n,
    TP_TRACK_PARAMS(TPX)
#undef TPX
    NP
};
enum K : int {
#define TPX(n) K_##n,
    TP_KIT_PARAMS(TPX)
#undef TPX
    NK
};

inline const char* const* trackParamNames()
{
    static const char* n[] = {
#define TPX(x) #x,
        TP_TRACK_PARAMS(TPX)
#undef TPX
    };
    return n;
}
inline const char* const* kitParamNames()
{
    static const char* n[] = {
#define TPX(x) #x,
        TP_KIT_PARAMS(TPX)
#undef TPX
    };
    return n;
}
inline int trackParamIndex (const std::string& k) { auto n = trackParamNames(); for (int i = 0; i < NP; ++i) if (k == n[i]) return i; return -1; }
inline int kitParamIndex (const std::string& k)
{
    auto n = kitParamNames(); for (int i = 0; i < NK; ++i) if (k == n[i]) return i; return -1;
}

constexpr int TRIG_FIRST = P_note, TRIG_LAST = P_port;      // trig page params (saved with the pattern)
constexpr int SOUND_FIRST = P_s0;                           // preset params start here

enum Machine : int { M_FMTONE = 0, M_FMDRUM, M_WAVETONE, M_SWARMER, M_MIDI, NMACH };
enum Filter : int { F_MULTI = 0, F_LP4, F_LEGACY, F_COMBM, F_COMBP, F_EQ, NFILT };
inline int machineId (const std::string& s) { const char* n[] = {"fmtone","fmdrum","wavetone","swarmer","midi"}; for (int i = 0; i < NMACH; ++i) if (s == n[i]) return i; return 0; }
inline int filterId (const std::string& s) { const char* n[] = {"multi","lp4","legacy","combm","combp","eq"}; for (int i = 0; i < NFILT; ++i) if (s == n[i]) return i; return 0; }

} // namespace tp
