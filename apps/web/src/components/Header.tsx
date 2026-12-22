"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Sun,
  Moon,
  User as UserIcon,
  LogOut,
  CreditCard,
  Key,
  Layers,
  FileText,
  ShieldCheck,
  Server,
  BookOpen,
  Bot,
  Menu,
  X,
} from "lucide-react";
import { authApi, AuthUser } from "@/lib/auth";
import { guestApi } from "@/lib/guest";
import { useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface HeaderProps {
  creditsBalance?: number;
  guestCredits?: number | null;
  guestLimit?: number;
  itemsProcessed?: number;
  maxItems?: number;
  plan?: string;
}

export function Header({
  creditsBalance,
  guestCredits,
  guestLimit = 10,
  itemsProcessed = 0,
  maxItems = 5,
  plan = "free",
}: HeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [fetchedGuestCredits, setFetchedGuestCredits] = useState<number | null>(null);
  const [fetchedGuestLimit, setFetchedGuestLimit] = useState<number>(10);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const refreshCurrentUser = () => {
    authApi
      .getCurrentUser()
      .then((user) => {
        setCurrentUser(user);
        if (!user && typeof guestCredits !== "number") {
          guestApi
            .getStatus()
            .then((gs) => {
              setFetchedGuestCredits(gs.credits_remaining);
              setFetchedGuestLimit(gs.guest_limit || 10);
            })
            .catch(() => {});
        }
      })
      .catch(() => setCurrentUser(null));
  };

  const effectiveGuestCredits =
    typeof guestCredits === "number" ? guestCredits : fetchedGuestCredits;
  const effectiveGuestLimit = guestCredits !== undefined ? guestLimit : fetchedGuestLimit;

  useEffect(() => {
    setMobileMenuOpen(false);
    refreshCurrentUser();
  }, [pathname]);

  useEffect(() => {
    const handleCreditsUpdated = () => refreshCurrentUser();
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "openocr_auth") refreshCurrentUser();
    };
    window.addEventListener("openocr-credits-updated", handleCreditsUpdated);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", handleCreditsUpdated);
    return () => {
      window.removeEventListener("openocr-credits-updated", handleCreditsUpdated);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleCreditsUpdated);
    };
  }, []);

  const handleLogout = async () => {
    try {
      await authApi.logout();
      setCurrentUser(null);
      router.push("/login");
    } catch {
      setCurrentUser(null);
      router.push("/login");
    }
  };

  const navLinks = [
    { href: "/solutions", label: "Solutions" },
    { href: "/api", label: "API" },
    { href: "/docs", label: "Docs" },
    { href: "/pricing", label: "Pricing" },
    { href: "/self-hosted", label: "Self-Hosted" },
    { href: "https://support.openocr.pro", label: "Support" },
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-200 dark:border-[#292d30] bg-white/95 dark:bg-[#000000]/95 backdrop-blur-[25px] px-3 sm:px-6 lg:px-8 py-2.5 transition-colors select-none">
      <div className="max-w-[1720px] mx-auto flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Brand Logo - Button for Light Table Studio */}
        <div className="flex items-center gap-4 xl:gap-8 min-w-0 shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2 px-1.5 sm:px-2.5 py-1.5 -ml-1 sm:-ml-2 rounded-[6px] border border-transparent hover:border-zinc-200 dark:hover:border-[#292d30] hover:bg-zinc-100 dark:hover:bg-[#0b0e14] active:bg-zinc-200 dark:active:bg-[#14171f] text-left transition-all cursor-pointer group select-none"
            title="Light Table Studio (Home)"
            aria-label="Open Light Table Studio"
          >
            <div className="h-6 w-6 rounded-[4px] bg-zinc-900 text-white dark:bg-white dark:text-black flex items-center justify-center font-mono font-bold text-xs shadow-none group-hover:bg-[#9281f7] group-hover:text-black transition-colors shrink-0">
              //
            </div>
            <div className="flex items-center gap-2">
              <span className="font-serif font-bold text-[15px] sm:text-base tracking-tight text-zinc-900 dark:text-white transition-colors">
                OpenOCR
              </span>
              <span className="hidden sm:inline-block text-[10px] font-mono px-2 py-0.5 rounded-[6px] border border-zinc-200 dark:border-[#292d30] text-zinc-500 dark:text-[#a1a4a5] bg-zinc-50 dark:bg-[#000000] group-hover:border-[#9281f7]/50 group-hover:text-purple-600 dark:group-hover:text-[#baa7ff] transition-colors">
                v1.2
              </span>
            </div>
          </Link>

          {/* Primary Navigation Links */}
          <nav className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) => {
              const active = pathname === link.href;
              const cls = `px-2.5 py-1.5 rounded-[6px] text-xs font-mono tracking-tight transition-colors whitespace-nowrap ${
                active
                  ? "text-purple-600 dark:text-[#9281f7] font-semibold bg-purple-50 dark:bg-[#9281f7]/10 border border-purple-200 dark:border-[#9281f7]/30"
                  : "text-zinc-600 dark:text-[#a1a4a5] hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#0b0e14] border border-transparent"
              }`;
              if (link.href.startsWith("http")) {
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cls}
                  >
                    {link.label}
                  </a>
                );
              }
              return (
                <Link key={link.href} href={link.href} className={cls}>
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right Session Controls & Theme Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Assistant Trigger Button */}
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("open-openocr-chat"));
              }
            }}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-[6px] bg-transparent border border-zinc-200 dark:border-[#292d30] text-zinc-600 dark:text-[#a1a4a5] hover:text-zinc-900 dark:hover:text-white hover:border-zinc-400 dark:hover:border-white transition-colors cursor-pointer"
            title="Open AI Assistant QA Chatbot"
            aria-label="Open Assistant Chatbot"
          >
            <Bot className="w-3.5 h-3.5 text-purple-600 dark:text-[#9281f7]" />
            <span>Assistant</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#3ad389]" />
          </button>

          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={toggleTheme}
            className="p-1.5 rounded-[6px] border border-zinc-200 dark:border-[#292d30] text-zinc-600 dark:text-[#a1a4a5] hover:text-zinc-900 dark:hover:text-white hover:border-zinc-400 dark:hover:border-white transition-colors cursor-pointer"
            title={isDark ? "Switch to Light Theme" : "Switch to Dark Theme"}
            aria-label="Toggle visual theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-[#ffca16]" /> : <Moon className="w-4 h-4 text-zinc-700" />}
          </button>

          {/* User Session Desk */}
          {currentUser ? (
            <div className="flex items-center gap-2">
              <Link href="/billing">
                <Button variant="outline" size="xs" leftIcon={<CreditCard className="w-3.5 h-3.5" />}>
                  <span className="font-mono tabular-nums">
                    {(typeof creditsBalance === "number"
                      ? creditsBalance
                      : currentUser.credit_balance ?? 0
                    ).toLocaleString()}
                  </span>{" "}
                  Credits
                </Button>
              </Link>

              <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 bg-[var(--surface-subtle)] border border-[var(--line-hairline)] rounded-sm text-xs font-mono">
                <UserIcon className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                <span className="max-w-[120px] truncate text-[var(--ink-primary)]">
                  {currentUser.email}
                </span>
                <Badge variant={currentUser.plan === "pro" ? "signal" : "outline"} className="text-[10px]">
                  {currentUser.plan.toUpperCase()}
                </Badge>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="p-1.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error-subtle)] transition-colors focus-visible:outline-none"
                title="Sign out of OpenOCR session"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              {typeof effectiveGuestCredits === "number" && (
                <Link
                  href="/signup?next=/"
                  title={
                    effectiveGuestCredits <= 0
                      ? "10/10 guest credits used. Sign in to unlock 20 free credits."
                      : `${effectiveGuestCredits} of ${effectiveGuestLimit} free guest credits left. Sign up for 20 credits.`
                  }
                  className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border text-[11px] font-mono transition-colors ${
                    effectiveGuestCredits <= 0
                      ? "border-purple-400 dark:border-[#9281f7]/60 bg-purple-50 dark:bg-[#9281f7]/15 text-purple-700 dark:text-[#baa7ff] font-semibold"
                      : "border-zinc-200 dark:border-[#292d30] bg-zinc-50 dark:bg-[#08080a] text-zinc-600 dark:text-[#a1a4a5] hover:border-purple-400 dark:hover:border-[#9281f7]"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      effectiveGuestCredits <= 0 ? "bg-amber-400" : "bg-[#3ad389]"
                    }`}
                  />
                  <span className="tabular-nums">
                    {effectiveGuestCredits <= 0
                      ? `0/${effectiveGuestLimit} · +20 on Sign-In`
                      : `${effectiveGuestCredits}/${effectiveGuestLimit} Free`}
                  </span>
                </Link>
              )}
              <Link href="/login">
                <Button variant="subtle" size="xs" className="sm:h-8 sm:px-3 sm:text-xs">
                  Sign In
                </Button>
              </Link>
              <Link href="/signup">
                <Button variant="primary" size="xs" className="sm:h-8 sm:px-3 sm:text-xs">
                  Register
                </Button>
              </Link>
            </div>
          )}

          {/* Mobile & Tablet Menu Toggle Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden p-1.5 rounded-sm border border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] transition-colors focus-visible:outline-none"
            title="Toggle Navigation Menu"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Drawer Navigation Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[var(--line-hairline)] mt-2.5 pt-3 pb-2 space-y-1 bg-[var(--surface-base)] animate-in fade-in slide-in-from-top-2 duration-150">
          {navLinks.map((link) => {
            const active = pathname === link.href;
            const cls = `flex items-center justify-between px-3 py-2 rounded-sm text-xs font-mono transition-colors ${
              active
                ? "text-[var(--signal)] font-bold bg-[var(--signal-subtle)] border-l-2 border-l-[var(--signal)]"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            }`;
            if (link.href.startsWith("http")) {
              return (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cls}
                >
                  <span>{link.label}</span>
                  {link.label === "Support" && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--signal-subtle)] text-[var(--signal)] border border-[var(--signal)]/30 font-bold">
                      Help Desk
                    </span>
                  )}
                </a>
              );
            }
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className={cls}
              >
                <span>{link.label}</span>
                {link.label === "Support" && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--signal-subtle)] text-[var(--signal)] border border-[var(--signal)]/30 font-bold">
                    Help Desk
                  </span>
                )}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("open-openocr-chat"));
              }
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-sm text-xs font-mono text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Bot className="w-3.5 h-3.5 text-[#9281f7]" />
              Open AI Assistant
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#3ad389]" />
          </button>
        </div>
      )}
    </header>
  );
}
