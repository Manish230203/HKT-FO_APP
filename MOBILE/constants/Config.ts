const rawBaseUrl =
  process.env.EXPO_PUBLIC_BASE_URL ||
  process.env.EXPO_PUBLIC_API_URL ||
  "https://tarot-carrot-celery.ngrok-free.dev";

export const Config = {
  BASE_URL: rawBaseUrl.trim().replace(/\/+$/, "").replace(/\/api\/?$/i, ""),
  ALLOWED_RADIUS: 700, // meters
};
