import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { RiLoader4Line } from "@remixicon/react";
import { fetchChapters, getChapterSuggestions } from "../api/quranApi";
import Navbar from "../components/global/Navbar";
import Footer from "../components/global/Footer";

const TajweedHome = () => {
  const navigate = useNavigate();
  const [chapters, setChapters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetchChapters()
      .then((data) => setChapters(data || []))
      .catch(() => setChapters([]))
      .finally(() => setLoading(false));
  }, []);

  const visible = useMemo(
    () => (query.trim() ? getChapterSuggestions(chapters, query) : chapters),
    [chapters, query]
  );

  return (
    <div className="theme-page min-h-screen theme-transition flex flex-col justify-between">
      <div>
        <Navbar />

        <main className="max-w-6xl mx-auto px-4 md:px-8 py-10">
          <h1 className="text-2xl sm:text-3xl font-extrabold theme-text">Tajweed Practice</h1>
          <p className="theme-muted mt-2 mb-6 max-w-xl">
            Choose a surah to practise. You will hear the correct recitation, then recite and get feedback word by word.
          </p>

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or number"
            aria-label="Search surahs"
            className="w-full max-w-md bg-theme-soft border border-theme rounded-xl px-4 py-2.5 text-sm theme-text mb-8"
          />

          {loading ? (
            <div className="flex justify-center py-20">
              <RiLoader4Line size={32} className="theme-accent animate-spin" />
            </div>
          ) : visible.length === 0 ? (
            <p className="theme-muted">No surah matches "{query}". Try the English name or the surah number.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visible.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate(`/surah/${c.id}?tajweed=1`)}
                  className="theme-card flex items-center justify-between gap-4 px-4 py-3.5 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="theme-badge">{c.id}</span>
                    <span>
                      <span className="block font-bold theme-text">{c.name_simple}</span>
                      <span className="block text-xs theme-muted">
                        {c.translated_name?.name} - {c.verses_count} verses
                      </span>
                    </span>
                  </span>
                  <span className="font-arabic text-xl theme-text">{c.name_arabic}</span>
                </button>
              ))}
            </div>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
};

export default TajweedHome;