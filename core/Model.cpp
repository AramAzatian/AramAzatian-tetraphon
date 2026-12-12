// Tetraphon — JSON parsing of the shared parameter table and of patterns / presets / project globals.
#include "Model.h"
#include "json.hpp"
#include <cmath>
#include <algorithm>

namespace tp {
using nlohmann::json;

static ParamDef defOf (const json& p)
{
    ParamDef d; d.mn = p.value ("min", 0.0f); d.mx = p.value ("max", 127.0f); d.def = p.value ("def", 0.0f); return d;
}

bool Tables::load (const std::string& txt)
{
    auto j = json::parse (txt, nullptr, false);
    if (j.is_discarded()) return false;
    // defaults for every index, then fill from the JSON pages
    for (auto& d : tp) d = ParamDef{};
    for (auto& d : kp) d = ParamDef{};
    auto putT = [&] (const json& p) { if (! p.is_object()) return; int i = trackParamIndex (p.value ("k", std::string())); if (i >= 0) tp[i] = defOf (p); };
    auto putK = [&] (const json& p) { if (! p.is_object()) return; int i = kitParamIndex (p.value ("k", std::string())); if (i >= 0) kp[i] = defOf (p); };
    for (auto& pg : j["trig"]) for (auto& p : pg) putT (p);
    for (auto& p : j["fenv"]) putT (p);
    putT (j["fenvDepth"]);
    for (auto& p : j["fltr2"]) putT (p);
    for (auto& p : j["amp"]) putT (p);
    for (auto& p : j["fx"]) putT (p);
    for (auto& l : j["lfo"]) for (auto& p : l) putT (p);
    // LFO DEST range = destination list length
    const int nd = (int) j["dest"]["audio"].size();
    tp[P_l1dest].mx = tp[P_l2dest].mx = tp[P_l3dest].mx = (float) (nd - 1);
    // filters: E/F/G slots
    const char* fn[] = {"multi","lp4","legacy","combm","combp","eq"};
    for (int f = 0; f < NFILT; ++f)
    {
        auto& F = j["filters"][fn[f]];
        const char* sl[] = {"E","F","G"};
        for (int s = 0; s < 3; ++s) { filt[f][s] = F[sl[s]].is_object() ? defOf (F[sl[s]]) : ParamDef{0, 0, 0}; }
    }
    tp[P_ffrq] = filt[F_MULTI][0]; tp[P_fF] = filt[F_MULTI][1]; tp[P_fG] = filt[F_MULTI][2];
    // machines
    const char* mn[] = {"fmtone","fmdrum","wavetone","swarmer","midi"};
    for (int m = 0; m < NMACH; ++m)
    {
        for (int s = 0; s < 32; ++s) { mach[m][s] = ParamDef{0, 127, 0}; machHas[m][s] = false; }
        int pi = 0;
        for (auto& pg : j["machines"][mn[m]]["pages"])
        {
            int ki = 0;
            for (auto& p : pg) { const int s = pi * 8 + ki; if (p.is_object() && s < 32) { mach[m][s] = defOf (p); machHas[m][s] = true; } ++ki; }
            ++pi;
        }
        if (m == M_MIDI)
            for (const char* grp : {"fltr", "amp"})
                for (auto& pg : j["machines"]["midi"][grp]) for (auto& p : pg) putT (p);
    }
    for (int s = 0; s < 32; ++s) tp[P_s0 + s] = mach[M_FMTONE][s];
    for (auto& fx : j["sendfx"]) for (auto& p : fx["knobs"]) putK (p);
    for (auto& mx : j["mixer"]) for (auto& p : mx["knobs"]) putK (p);
    for (auto& p : j["kitx"]) putK (p);
    kp[K_dmix] = {0, 127, 100}; kp[K_rmix] = {0, 127, 100}; kp[K_cmix] = {0, 127, 100};

    lenN = 0; for (auto& v : j["lenTable"]) if (lenN < 128) lenTab[lenN++] = v.get<float>();
    int i = 0; for (auto& v : j["rate"]) if (i < 16) rate[i++] = v.get<float>();
    i = 0; for (auto& v : j["mult"]) if (i < 24) { mult[i].m = v.value ("m", 1.0f); mult[i].fix = v.value ("fix", 0) != 0; ++i; }
    cond.clear();
    for (auto& v : j["cond"])
    {
        const std::string s = v.get<std::string>(); Cond c;
        if (s == "PRE") c.type = Cond::Pre; else if (s == "!PRE") c.type = Cond::NotPre;
        else if (s == "NEI") c.type = Cond::Nei; else if (s == "!NEI") c.type = Cond::NotNei;
        else if (s == "1ST") c.type = Cond::First; else if (s == "!1ST") c.type = Cond::NotFirst;
        else if (s == "LST") c.type = Cond::Last; else if (s == "!LST") c.type = Cond::NotLast;
        else if (s.find (':') != std::string::npos)
        {
            const bool neg = s[0] == '!'; const auto q = s.substr (neg ? 1 : 0); const auto c2 = q.find (':');
            c.type = neg ? Cond::NotAB : Cond::AB; c.a = (uint8_t) std::stoi (q.substr (0, c2)); c.b = (uint8_t) std::stoi (q.substr (c2 + 1));
        }
        cond.push_back (c);
    }
    ratioC = j["ratioC"].get<std::vector<float>>(); ratioA = j["ratioA"].get<std::vector<float>>(); ratioB = j["ratioB"].get<std::vector<float>>();
    scales.clear(); for (auto& s : j["scales"]) scales.push_back (s[1].get<std::vector<int>>());
    destAudio.clear(); destMidi.clear();
    for (auto& d : j["dest"]["audio"]) destAudio.push_back (d[1].is_string() ? trackParamIndex (d[1].get<std::string>()) : -1);
    for (auto& d : j["dest"]["midi"]) destMidi.push_back (d[1].is_string() ? trackParamIndex (d[1].get<std::string>()) : -1);
    ok = true;
    return true;
}

void Tables::setMachine (Sound& s, int m) const
{
    s.mach = std::max (0, std::min (NMACH - 1, m));
    for (int k = 0; k < 32; ++k) s.p[P_s0 + k] = mach[s.mach][k].def;
}
void Tables::setFilter (Sound& s, int f) const
{
    s.filt = std::max (0, std::min (NFILT - 1, f));
    s.p[P_ffrq] = filt[s.filt][0].def; s.p[P_fF] = filt[s.filt][1].def; s.p[P_fG] = filt[s.filt][2].def;
}
void Tables::defaultSound (Sound& s, int m, int f) const
{
    for (int i = 0; i < NP; ++i) s.p[i] = tp[i].def;
    setMachine (s, m); setFilter (s, f);
    s.su = Setup{}; s.arp = Arp{};
    s.arp.nlen = 15;
}
void Tables::defaultKit (Kit& k) const
{
    for (int t = 0; t < 16; ++t) { defaultSound (k.tr[t], M_FMTONE, F_MULTI); k.lvl[t] = 100; k.layer[t] = 0; k.choke[t] = 0; }
    for (int i = 0; i < NK; ++i) k.k[i] = kp[i].def;
    k.compRoute = 0x1fffff; k.ptc = 0xffff; k.ptrans = 0;
}
void Tables::defaultPattern (Pattern& p) const
{
    p.bpm = 120; p.swing = 50; p.mode = 0; p.len = 16; p.spd = 4; p.chg = 0; p.rst = 0; p.pmute = 0; p.empty = true;
    defaultKit (p.kit);
    for (auto& t : p.tr)
    {
        t.len = 16; t.spd = 4; t.ttrans = 0; t.euc = Euclid{};
        for (int i = TRIG_FIRST; i <= TRIG_LAST; ++i) t.trig[i] = tp[i].def;
        for (auto& s : t.st) s = Step{};
        std::fill (std::begin (t.eucMask), std::end (t.eucMask), 0);
    }
    p.vc = VoiceCfg{};
    p.locks.clear(); p.notes.clear();
}

void euclidMask (PTrack& t)
{
    std::fill (std::begin (t.eucMask), std::end (t.eucMask), 0);
    const int n = std::max (1, std::min (128, t.len));
    auto gen = [n] (int k, int rot, uint8_t* out)
    {
        k = std::max (0, std::min (n, k));
        for (int i = 0; i < n; ++i) out[i] = 0;
        if (k == 0) return;
        for (int i = 0; i < n; ++i)
        {
            const int j = ((i - rot) % n + n) % n;              // Bjorklund-equivalent spacing: floor((i*k)/n) changes
            out[i] = (uint8_t) (((j * k) % n) < k ? 1 : 0);
        }
    };
    uint8_t a[128], b[128];
    gen (t.euc.pl1, t.euc.r1, a); gen (t.euc.pl2, t.euc.r2, b);
    for (int i = 0; i < n; ++i)
    {
        bool v = false;
        switch (t.euc.op)
        {
            case 0: v = a[i] || b[i]; break;           // OR
            case 1: v = (a[i] != 0) != (b[i] != 0); break; // XOR
            case 2: v = a[i] && b[i]; break;           // AND
            case 3: v = a[i] && ! b[i]; break;         // SUB
        }
        const int dst = ((i + t.euc.tro) % n + n) % n;
        t.eucMask[dst] = v ? 1 : 0;
    }
}

static void readMods (const json& a, ModSlot* out)
{
    for (int i = 0; i < 4; ++i) out[i] = ModSlot{};
    if (! a.is_array()) return;
    for (int i = 0; i < 4 && i < (int) a.size(); ++i)
        if (a[i].is_array() && a[i].size() >= 2 && a[i][0].is_string())
        { out[i].p = (int16_t) trackParamIndex (a[i][0].get<std::string>()); out[i].d = a[i][1].get<float>(); }
}

static void soundFromJson (const Tables& T, const json& j, Sound& s)
{
    const int m = machineId (j.value ("m", std::string ("fmtone"))), f = filterId (j.value ("f", std::string ("multi")));
    T.defaultSound (s, m, f);
    if (j.contains ("p") && j["p"].is_object())
        for (auto it = j["p"].begin(); it != j["p"].end(); ++it)
        {
            const int i = trackParamIndex (it.key());
            if (i >= SOUND_FIRST && it.value().is_number()) s.p[i] = it.value().get<float>();
        }
    if (j.contains ("su") && j["su"].is_object())
    {
        auto& u = j["su"];
        s.su.play = u.value ("play", 0); s.su.prio = u.value ("prio", 0); s.su.vcurve = u.value ("vc", 2); s.su.oct = u.value ("oct", 0); s.su.pbd = u.value ("pbd", 2);
        s.su.ptype = u.value ("pt", 0); s.su.pslope = u.value ("ps", 0); s.su.pamt = u.value ("pa", 100); s.su.pstyle = u.value ("pst", 0); s.su.pgate = u.value ("pg", 0);
        if (u.contains ("kt")) readMods (u["kt"], s.su.kt);
        if (u.contains ("vm")) readMods (u["vm"], s.su.vm);
        if (u.contains ("at")) readMods (u["at"], s.su.at);
        if (u.contains ("pb")) readMods (u["pb"], s.su.pb);
        if (u.contains ("mw")) readMods (u["mw"], s.su.mw);
        if (u.contains ("bc")) readMods (u["bc"], s.su.bc);
    }
    if (j.contains ("arp") && j["arp"].is_object())
    {
        auto& a = j["arp"];
        s.arp.mode = a.value ("m", 0); s.arp.spd = a.value ("spd", 8); s.arp.rng = a.value ("rng", 1); s.arp.nlen = a.value ("nl", 15); s.arp.len = std::max (1, std::min (16, a.value ("len", 16)));
        if (a.contains ("ofs") && a["ofs"].is_array()) for (int i = 0; i < 16 && i < (int) a["ofs"].size(); ++i) s.arp.ofs[i] = (int8_t) a["ofs"][i].get<int>();
        if (a.contains ("mu") && a["mu"].is_array()) for (int i = 0; i < 16 && i < (int) a["mu"].size(); ++i) s.arp.mute[i] = a["mu"][i].get<int>() != 0;
    }
}

bool parseSound (const Tables& T, const std::string& txt, Sound& out)
{
    auto j = json::parse (txt, nullptr, false);
    if (j.is_discarded() || ! j.is_object()) return false;
    soundFromJson (T, j, out); return true;
}

std::unique_ptr<Pattern> parsePattern (const Tables& T, const std::string& txt, std::string* err)
{
    auto j = json::parse (txt, nullptr, false);
    if (j.is_discarded() || ! j.is_object()) { if (err) *err = "pattern: bad json"; return nullptr; }
    auto P = std::make_unique<Pattern>();
    T.defaultPattern (*P);
    try
    {
        P->bpm = std::max (30.f, std::min (300.f, j.value ("bpm", 120.0f)));
        P->swing = std::max (50.f, std::min (80.f, j.value ("sw", 50.0f)));
        P->mode = j.value ("mode", 0); P->len = std::max (2, std::min (128, j.value ("len", 16))); P->spd = std::max (0, std::min (6, j.value ("spd", 4)));
        P->chg = std::max (0, j.value ("chg", 0)); P->rst = std::max (0, j.value ("rst", 0)); P->pmute = (uint16_t) j.value ("pm", 0);
        if (j.contains ("kit") && j["kit"].is_object())
        {
            auto& k = j["kit"];
            if (k.contains ("tr") && k["tr"].is_array())
                for (int t = 0; t < 16 && t < (int) k["tr"].size(); ++t) if (k["tr"][t].is_object()) soundFromJson (T, k["tr"][t], P->kit.tr[t]);
            if (k.contains ("lvl") && k["lvl"].is_array()) for (int t = 0; t < 16 && t < (int) k["lvl"].size(); ++t) P->kit.lvl[t] = k["lvl"][t].get<float>();
            if (k.contains ("k") && k["k"].is_object())
                for (auto it = k["k"].begin(); it != k["k"].end(); ++it) { const int i = kitParamIndex (it.key()); if (i >= 0 && it.value().is_number()) P->kit.k[i] = it.value().get<float>(); }
            P->kit.compRoute = k.value ("comp", 0x1fffffu);
            if (k.contains ("layer") && k["layer"].is_array()) for (int t = 0; t < 16 && t < (int) k["layer"].size(); ++t) P->kit.layer[t] = (uint16_t) k["layer"][t].get<int>();
            if (k.contains ("choke") && k["choke"].is_array()) for (int t = 0; t < 16 && t < (int) k["choke"].size(); ++t) P->kit.choke[t] = (uint16_t) k["choke"][t].get<int>();
            P->kit.ptc = (uint16_t) k.value ("ptc", 0xffff); P->kit.ptrans = k.value ("ptr", 0);
        }
        if (j.contains ("tr") && j["tr"].is_array())
            for (int t = 0; t < 16 && t < (int) j["tr"].size(); ++t)
            {
                auto& jt = j["tr"][t]; if (! jt.is_object()) continue;
                auto& tr = P->tr[t];
                tr.len = std::max (2, std::min (128, jt.value ("len", P->len))); tr.spd = std::max (0, std::min (6, jt.value ("spd", P->spd))); tr.ttrans = jt.value ("tt", 0);
                if (jt.contains ("tp") && jt["tp"].is_object())
                    for (auto it = jt["tp"].begin(); it != jt["tp"].end(); ++it) { const int i = trackParamIndex (it.key()); if (i >= TRIG_FIRST && i <= TRIG_LAST && it.value().is_number()) tr.trig[i] = it.value().get<float>(); }
                if (jt.contains ("euc") && jt["euc"].is_array() && jt["euc"].size() >= 7)
                {
                    auto& e = jt["euc"]; tr.euc.on = e[0].get<int>() != 0; tr.euc.pl1 = e[1]; tr.euc.pl2 = e[2]; tr.euc.r1 = e[3]; tr.euc.r2 = e[4]; tr.euc.tro = e[5]; tr.euc.op = e[6];
                }
                if (jt.contains ("st") && jt["st"].is_array())
                    for (auto& s : jt["st"])
                    {
                        if (! s.is_array() || s.size() < 2) continue;
                        const int i = s[0].get<int>(); if (i < 0 || i >= 128) continue;
                        Step& S = tr.st[i];
                        S.type = (uint8_t) s[1].get<int>();
                        S.micro = s.size() > 2 ? (int8_t) std::max (-23, std::min (23, s[2].get<int>())) : 0;
                        if (s.size() > 3 && s[3].is_object())
                        {
                            S.lo = (uint16_t) P->locks.size();
                            for (auto it = s[3].begin(); it != s[3].end(); ++it)
                            {
                                const int pi = trackParamIndex (it.key());
                                if (pi >= 0 && it.value().is_number()) P->locks.push_back ({ (uint8_t) pi, it.value().get<float>() });
                            }
                            S.lc = (uint16_t) (P->locks.size() - S.lo);
                        }
                        if (s.size() > 4 && s[4].is_array())
                        {
                            S.no = (uint16_t) P->notes.size();
                            for (auto& n : s[4])
                                if (n.is_array() && n.size() >= 4 && P->notes.size() - S.no < 16)
                                    P->notes.push_back ({ (int8_t) std::max (0, std::min (127, n[0].get<int>())), (uint8_t) std::max (1, std::min (127, n[1].get<int>())),
                                                          (uint8_t) std::max (0, std::min (127, n[2].get<int>())), (int8_t) std::max (-23, std::min (23, n[3].get<int>())) });
                            S.nc = (uint8_t) (P->notes.size() - S.no);
                        }
                        if (s.size() > 5 && s[5].is_number()) S.plock = (int16_t) s[5].get<int>();
                        if (S.type) P->empty = false;
                    }
                if (tr.euc.on) euclidMask (tr);
            }
        if (j.contains ("vc") && j["vc"].is_object())
        {
            auto& v = j["vc"]; P->vc.steal = v.value ("steal", 0); P->vc.reuse = v.value ("reuse", 1);
            if (v.contains ("lock") && v["lock"].is_array()) for (int t = 0; t < 16 && t < (int) v["lock"].size(); ++t) P->vc.locked[t] = v["lock"][t].get<int>();
            if (v.contains ("uni") && v["uni"].is_array())
                for (int t = 0; t < 16 && t < (int) v["uni"].size(); ++t)
                    if (v["uni"][t].is_array() && v["uni"][t].size() >= 3) { P->vc.uni[t] = v["uni"][t][0].get<int>() != 0; P->vc.uniAmt[t] = v["uni"][t][1]; P->vc.uniSpread[t] = v["uni"][t][2].get<float>(); }
        }
    }
    catch (const std::exception& e) { if (err) *err = std::string ("pattern: ") + e.what(); return nullptr; }
    return P;
}

std::unique_ptr<Globals> parseGlobals (const Tables& T, const std::string& txt, std::string* err)
{
    auto j = json::parse (txt, nullptr, false);
    if (j.is_discarded() || ! j.is_object()) { if (err) *err = "globals: bad json"; return nullptr; }
    auto G = std::make_unique<Globals>();
    for (auto& s : G->pool) T.defaultSound (s, M_FMTONE, F_MULTI);
    try
    {
        auto& S = G->s;
        S.tmode = j.value ("tmode", 0); S.bpm = std::max (30.f, std::min (300.f, j.value ("bpm", 120.0f))); S.mtune = j.value ("mtune", 440.0f);
        G->gmute = (uint16_t) j.value ("gm", 0);
        S.toMain = j.value ("toMain", 0xfffffu); S.toFx = j.value ("toFx", 0x7ffffu);
        if (j.contains ("metro")) { auto& m = j["metro"]; S.metro = m.value ("on", 0) != 0; S.sigN = m.value ("n", 4); S.sigD = m.value ("d", 4); S.metroVol = m.value ("vol", 64.0f); S.preroll = m.value ("pre", 0); }
        if (j.contains ("midi"))
        {
            auto& m = j["midi"];
            if (m.contains ("ch") && m["ch"].is_array()) for (int t = 0; t < 16 && t < (int) m["ch"].size(); ++t) S.chan[t] = m["ch"][t];
            S.autoCh = m.value ("auto", 14); S.fxCh = m.value ("fx", 0); S.pcInCh = m.value ("pcin", 0); S.pcOutCh = m.value ("pcout", 0);
            S.clockRecv = m.value ("crx", 1) != 0; S.clockSend = m.value ("ctx", 0) != 0; S.transRecv = m.value ("trx", 1) != 0; S.transSend = m.value ("ttx", 0) != 0;
            S.pcRecv = m.value ("pcrx", 1) != 0; S.pcSend = m.value ("pctx", 0) != 0; S.recvNotes = m.value ("notes", 1) != 0; S.recvCC = m.value ("cc", 1) != 0;
            S.inFrom = m.value ("in", 3); S.outTo = m.value ("out", 3);
        }
        if (j.contains ("usb")) { auto& u = j["usb"]; S.usbOut = u.value ("out", 0); S.usbL = u.value ("l", 0); S.usbR = u.value ("r", 0); S.usbPost = u.value ("post", 1) != 0; }
        if (j.contains ("pool") && j["pool"].is_array())
            for (int i = 0; i < 128 && i < (int) j["pool"].size(); ++i)
                if (j["pool"][i].is_object()) { soundFromJson (T, j["pool"][i], G->pool[(size_t) i]); G->poolUsed[(size_t) i] = true; }
        if (j.contains ("songs") && j["songs"].is_array())
            for (int i = 0; i < 16 && i < (int) j["songs"].size(); ++i)
            {
                auto& s = j["songs"][i]; if (! s.is_object()) continue;
                G->songs[i].loop = s.value ("loop", 1) != 0;
                if (s.contains ("rows") && s["rows"].is_array())
                    for (auto& r : s["rows"])
                        if (r.is_array() && r.size() >= 4)
                        {
                            SongRow R; R.pat = std::max (0, std::min (127, r[0].get<int>())); R.rep = std::max (1, r[1].get<int>()); R.len = r[2].get<int>(); R.bpm = r[3].get<float>();
                            if (r.size() > 4 && r[4].is_number() && r[4].get<int>() >= 0) { R.hasMute = true; R.mute = (uint16_t) r[4].get<int>(); }
                            G->songs[i].rows.push_back (R);
                        }
            }
    }
    catch (const std::exception& e) { if (err) *err = std::string ("globals: ") + e.what(); return nullptr; }
    return G;
}

} // namespace tp
