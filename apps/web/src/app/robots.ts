import { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = SITE_URL;
  const isProduction = process.env.NODE_ENV === "production";

  if (!isProduction && process.env.VERCEL_ENV !== "production") {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  const publicAllow = [
    "/",
    "/solutions",
    "/solutions/",
    "/api",
    "/docs",
    "/pricing",
    "/self-hosted",
    "/support",
    "/privacy",
    "/terms",
    "/llms.txt",
    "/llms-full.txt",
  ];

  const privateDisallow = [
    "/api/extract",
    "/api/v1/",
    "/api/indexnow-key",
    "/v1/",
    "/admin/",
    "/billing",
    "/verify-email",
    "/reset-password",
    "/forgot-password",
    "/login",
    "/signup",
    "/dev/",
    "/registry/",
    "/maintenance",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        userAgent: [
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "PerplexityBot",
          "Perplexity-User",
          "ClaudeBot",
          "Claude-Web",
          "anthropic-ai",
          "Googlebot",
          "Google-Extended",
          "Bingbot",
          "Applebot",
          "Applebot-Extended",
          "DuckAssistBot",
          "Yandex",
        ],
        allow: publicAllow,
        disallow: privateDisallow,
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
