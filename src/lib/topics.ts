export const TOPIC_META: Record<string, { label: string; emoji: string }> = {
  geography: { label: "Geography", emoji: "🗺️" },
  history: { label: "World history", emoji: "🏛️" },
  science: { label: "Science", emoji: "🔬" },
  technology: { label: "Technology", emoji: "💡" },
  culture: { label: "Culture", emoji: "🎎" },
  language: { label: "Language", emoji: "🗣️" },
  nature: { label: "Nature", emoji: "🌿" },
  sports: { label: "Sports", emoji: "🏅" },
  arts: { label: "Arts", emoji: "🎨" },
  general: { label: "World facts", emoji: "🌍" },
};

export const topicMeta = (t: string) => TOPIC_META[t] ?? { label: t, emoji: "🌍" };
