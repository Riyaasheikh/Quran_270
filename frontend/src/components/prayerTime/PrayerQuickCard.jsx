import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  RiTimeLine,
  RiCalculatorLine,
  RiCompass3Line,
  RiMoonClearLine,
  RiArrowRightUpLine,
  RiMicLine,
  RiMapPinLine,
  RiSparklingFill,
  RiLiveLine,
} from "@remixicon/react";
import SectionWrapper from "../../ui/SectionWrapper";

const PrayerQuickCard = () => {
  const [timings, setTimings] = useState(null);
  const [tomorrowTimings, setTomorrowTimings] = useState(null);
  const [daysUntilRamadan, setDaysUntilRamadan] = useState(null);
  const [now, setNow] = useState(new Date());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const defaultLat = 31.5204;
    const defaultLon = 74.3587;

    const loadPrayerAndRamadan = async (lat, lon) => {
      try {
        const todayTs = Math.floor(Date.now() / 1000);
        const tomorrowTs = todayTs + 86400;

        const [todayRes, tomorrowRes] = await Promise.all([
          fetch(
            `https://api.aladhan.com/v1/timings/${todayTs}?latitude=${lat}&longitude=${lon}&method=1&school=1`
          ).then((r) => r.json()),
          fetch(
            `https://api.aladhan.com/v1/timings/${tomorrowTs}?latitude=${lat}&longitude=${lon}&method=1&school=1`
          ).then((r) => r.json()),
        ]);

        if (todayRes?.data) {
          setTimings(todayRes.data.timings);
          const hDate = todayRes.data.date?.hijri;

          if (hDate && Number(hDate.month?.number) !== 9) {
            const targetYear =
              Number(hDate.month.number) > 9
                ? Number(hDate.year) + 1
                : Number(hDate.year);

            const ramadanRes = await fetch(
              `https://api.aladhan.com/v1/hToG/01-09-${targetYear}`
            ).then((r) => r.json());

            if (ramadanRes?.data?.gregorian?.date) {
              const [dd, mm, yyyy] = ramadanRes.data.gregorian.date
                .split("-")
                .map(Number);
              const ramadanStart = new Date(yyyy, mm - 1, dd);
              const midnight = new Date();
              midnight.setHours(0, 0, 0, 0);
              const diff = Math.max(
                1,
                Math.round((ramadanStart - midnight) / (1000 * 60 * 60 * 24))
              );
              setDaysUntilRamadan(diff);
            }
          } else {
            setDaysUntilRamadan(0);
          }
        }

        if (tomorrowRes?.data) {
          setTomorrowTimings(tomorrowRes.data.timings);
        }
      } catch (err) {
        console.error("PrayerQuickCard load error:", err);
      } finally {
        setLoading(false);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => loadPrayerAndRamadan(pos.coords.latitude, pos.coords.longitude),
        () => loadPrayerAndRamadan(defaultLat, defaultLon),
        { timeout: 8000 }
      );
    } else {
      loadPrayerAndRamadan(defaultLat, defaultLon);
    }
  }, []);

  const handleOpenGuide = () => {
    window.dispatchEvent(new CustomEvent("open-guide-chat"));
  };

  if (loading || !timings) return null;

  const parseTime = (rawTime, addDays = 0) => {
    const [h, m] = rawTime.split(" ")[0].split(":").map(Number);
    const d = new Date(now);
    d.setDate(d.getDate() + addDays);
    d.setHours(h, m, 0, 0);
    return d;
  };

  const formatCountdown = (ms) => {
    if (ms <= 0) return "00:00:00";
    const totalSec = Math.floor(ms / 1000);
    const hrs = String(Math.floor(totalSec / 3600)).padStart(2, "0");
    const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
    const secs = String(totalSec % 60).padStart(2, "0");
    return `${hrs}:${mins}:${secs}`;
  };

  const schedule = [
    { name: "Fajr", time: parseTime(timings.Fajr), label: timings.Fajr.split(" ")[0] },
    { name: "Sunrise", time: parseTime(timings.Sunrise), label: timings.Sunrise.split(" ")[0] },
    { name: "Dhuhr", time: parseTime(timings.Dhuhr), label: timings.Dhuhr.split(" ")[0] },
    { name: "Asr", time: parseTime(timings.Asr), label: timings.Asr.split(" ")[0] },
    { name: "Maghrib", time: parseTime(timings.Maghrib), label: timings.Maghrib.split(" ")[0] },
    { name: "Isha", time: parseTime(timings.Isha), label: timings.Isha.split(" ")[0] },
  ];

  let currentPrayer = schedule[schedule.length - 1];
  let nextPrayer = {
    name: "Fajr",
    time: tomorrowTimings?.Fajr ? parseTime(tomorrowTimings.Fajr, 1) : parseTime(timings.Fajr, 1),
    label: tomorrowTimings?.Fajr?.split(" ")[0] || timings.Fajr.split(" ")[0],
  };

  for (let i = 0; i < schedule.length; i++) {
    if (now >= schedule[i].time) {
      currentPrayer = schedule[i];
      nextPrayer =
        i + 1 < schedule.length
          ? schedule[i + 1]
          : {
              name: "Fajr",
              time: tomorrowTimings?.Fajr
                ? parseTime(tomorrowTimings.Fajr, 1)
                : parseTime(timings.Fajr, 1),
              label: tomorrowTimings?.Fajr?.split(" ")[0] || timings.Fajr.split(" ")[0],
            };
    }
  }

  if (now < schedule[0].time) {
    currentPrayer = { name: "Isha", label: timings.Isha.split(" ")[0] };
    nextPrayer = schedule[0];
  }

  const nextCountdown = formatCountdown(nextPrayer.time - now);

  const quickTools = [
    {
      key: "nav.prayer",
      label: "Prayer Times",
      subtitle: "Daily schedule",
      path: "/prayer-times",
      icon: RiTimeLine,
      tone: "accent",
    },
    {
      key: "nav.tajweed",
      label: "Tajweed Practice",
      subtitle: "Recitation coach",
      path: "/tajweed",
      icon: RiMicLine,
      tone: "gold",
    },
    {
      key: "mosques.finder",
      label: "Mosque Finder",
      subtitle: "Nearby masajid",
      path: "/mosques",
      icon: RiMapPinLine,
      tone: "accent",
    },
    {
      key: "nav.zakat",
      label: "Zakat Calculator",
      subtitle: "Nisab & wealth",
      path: "/zakat",
      icon: RiCalculatorLine,
      tone: "gold",
    },
    {
      key: "nav.fasting",
      label: "Fasting Hub",
      subtitle:
        daysUntilRamadan && daysUntilRamadan > 0
          ? `Ramadan in ${daysUntilRamadan}d`
          : "Suhoor & Iftar",
      path: "/fasting",
      icon: RiMoonClearLine,
      tone: "accent",
    },
    {
      key: "nav.qibla",
      label: "Qibla Direction",
      subtitle: "Kaaba compass",
      path: "/mosques",
      icon: RiCompass3Line,
      tone: "gold",
    },
  ];

  return (
    <SectionWrapper>
      <div className="theme-card relative overflow-hidden w-full p-5 sm:p-7 rounded-3xl border border-theme shadow-lg space-y-6">
        {/* Top Row: Live Prayer Status + Ask The Guide CTA */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-theme">
          {/* Status Pills */}
          <div className="flex flex-wrap items-center gap-3 sm:gap-4" dir="ltr">
            {/* Current Prayer */}
            <div className="flex items-center gap-3.5 px-4 py-3 rounded-2xl bg-theme-soft border border-theme min-w-[165px]">
              <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <RiLiveLine size={18} />
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider theme-subtle">
                  Current Window
                </span>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <span className="text-base sm:text-lg font-extrabold theme-accent">
                    {currentPrayer.name}
                  </span>
                  <span className="text-xs font-mono font-bold theme-muted">
                    {currentPrayer.label}
                  </span>
                </div>
              </div>
            </div>

            {/* Next Prayer Countdown */}
            <div className="flex items-center gap-3.5 px-4 py-3 rounded-2xl bg-gold-soft/40 border border-gold/30 min-w-[195px]">
              <div className="w-9 h-9 rounded-xl bg-gold-soft theme-gold flex items-center justify-center shrink-0">
                <RiTimeLine size={18} />
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider theme-gold">
                  Next · {nextPrayer.name} ({nextPrayer.label})
                </span>
                <span className="text-base sm:text-lg font-extrabold font-mono theme-text mt-0.5 block">
                  -{nextCountdown}
                </span>
              </div>
            </div>
          </div>

          {/* Ask The Guide Interactive Launcher */}
          <button
            type="button"
            onClick={handleOpenGuide}
            className="group relative flex items-center justify-between lg:justify-start gap-3.5 px-5 py-3.5 rounded-2xl bg-accent text-[var(--accent-foreground)] shadow-md hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <RiSparklingFill size={18} />
            </span>
            <div className="text-left">
              <span className="block text-xs sm:text-sm font-extrabold leading-tight">
                Ask The Guide
              </span>
              <span className="block text-[11px] opacity-85">
                AI Islamic Q&amp;A &amp; Site Navigator
              </span>
            </div>
            <RiArrowRightUpLine
              size={18}
              className="ml-1 opacity-80 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0"
            />
          </button>
        </div>

        {/* Bottom Grid: Sanctuary Quick Actions */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {quickTools.map((tool) => {
            const Icon = tool.icon;
            const isGold = tool.tone === "gold";

            return (
              <Link
                key={tool.key}
                to={tool.path}
                className="group flex flex-col justify-between p-3.5 rounded-2xl bg-theme-soft/70 hover:bg-theme-soft border border-theme hover:border-accent/40 transition-all duration-200"
              >
                <div className="flex items-center justify-between mb-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
                      isGold
                        ? "bg-gold-soft theme-gold"
                        : "bg-accent-soft theme-accent"
                    }`}
                  >
                    <Icon size={18} />
                  </div>
                  <RiArrowRightUpLine
                    size={15}
                    className="theme-subtle group-hover:theme-accent transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 rtl:rotate-270"
                  />
                </div>

                <div>
                  <span className="block text-xs sm:text-[13px] font-bold theme-text group-hover:theme-accent transition-colors leading-snug">
                    {tool.label}
                  </span>
                  <span className="block text-[11px] theme-muted mt-0.5 truncate">
                    {tool.subtitle}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </SectionWrapper>
  );
};

export default PrayerQuickCard;