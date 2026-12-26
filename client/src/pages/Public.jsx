import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useParams,
} from "react-router-dom";
import { motion } from "framer-motion";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCheck,
  ChevronDown,
  FileText,
  GitBranch,
  Globe2,
  Heart,
  Image,
  LockKeyhole,
  Menu,
  MessageCircle,
  Mic,
  MonitorSmartphone,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Wifi,
  X,
} from "lucide-react";
import {
  Avatar,
  Brand,
  Busy,
  Field,
  InstallButton,
  ThemeSelect,
} from "../components/common";
import { AmbientHero } from "../components/AmbientHero";
import { request, showError } from "../store";

const links = [
  ["/", "Home"],
  ["/features", "Features"],
  ["/about", "About"],
  ["/security", "Security"],
  ["/help", "Help"],
  ["/contact", "Contact"],
];

const features = [
  [
    MessageCircle,
    "Meaningful conversations",
    "Real-time messaging with delivery ticks, reactions, replies, voice notes, and crisp grouping.",
  ],
  [
    Video,
    "Crystal-clear calls",
    "Start 1:1 voice or video calls with draggable PiP, wake lock, and smooth reconnection.",
  ],
  [
    GitBranch,
    "Built to branch & scale",
    "Modular architecture ready for conversation branching and structured interactive messages.",
  ],
  [
    Image,
    "Private media sharing",
    "Photos, videos, voice notes, and documents delivered through expiring signed links.",
  ],
  [
    ShieldCheck,
    "Privacy in your hands",
    "Granular controls over who sees your profile, online status, requests, calls, and receipts.",
  ],
  [
    MonitorSmartphone,
    "Install anywhere",
    "Offline-ready PWA shell that feels native across desktop, Android, and iOS.",
  ],
];

const faq = [
  [
    "Do I need a phone number to find friends?",
    "You can find friends by username or share a personal invitation link. Your phone number is private by default.",
  ],
  [
    "Can I install Keep in Touch?",
    "Yes. Supported browsers allow you to install the app. See the installation guide for your device.",
  ],
  [
    "Can I make calls over Wi-Fi?",
    "Yes. Voice and video calls require internet connectivity, microphone permissions and compatible network configuration.",
  ],
  [
    "How do I control my privacy?",
    "Open your privacy settings to manage profile visibility, connection requests, calls, and read receipts.",
  ],
];

export function PublicLayout() {
  const [menu, setMenu] = useState(false);
  const settings = useSelector((state) => state.settings);
  const location = useLocation();
  const isHome = location.pathname === "/";
  useEffect(() => setMenu(false), [location.pathname]);

  return (
    <div className="public-layout">
      <header className={`site-header ${isHome ? "is-obsidian" : ""}`}>
        <div className="site-nav">
          <Brand />
          <nav
            className={menu ? "site-links open" : "site-links"}
            aria-label="Main navigation"
          >
            {links.map(([url, name]) => (
              <NavLink key={url} to={url} end={url === "/"}>
                {name}
              </NavLink>
            ))}
          </nav>
          <div className="nav-actions">
            <ThemeSelect />
            <InstallButton compact className="nav-install" />
            <Link to="/login" className="nav-login">
              Sign in
            </Link>
            <Link to="/register" className="cream-pill-btn btn-sm-pill nav-cta">
              Get Started <ArrowUpRight size={14} />
            </Link>
            <button
              type="button"
              className="icon-button mobile-menu"
              onClick={() => setMenu(!menu)}
              aria-label="Toggle menu"
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {settings.announcement && (
        <div className="public-announcement" role="status">
          {settings.announcement}
        </div>
      )}
      <Outlet />
      <footer className="site-footer obsidian-footer">
        <div className="footer-grid">
          <div>
            <Brand />
            <p>
              {settings.brand?.tagline || "Stay close, no matter the distance."}
            </p>
            {settings.footer && <p>{settings.footer}</p>}
          </div>
          {[
            [
              "Product",
              [
                ["Features", "/features"],
                ["Messaging", "/features#messaging"],
                ["Voice & video calls", "/features#calling"],
                ["Install app", "/install"],
              ],
            ],
            [
              "Company",
              [
                ["About us", "/about"],
                ["Contact us", "/contact"],
                ["Our mission", "/about#mission"],
              ],
            ],
            [
              "Support",
              [
                ["Help center", "/help"],
                ["FAQ", "/#faq"],
                ["System status", "/status"],
                ["Report an issue", "/contact"],
              ],
            ],
            [
              "Legal",
              [
                ["Privacy policy", "/privacy"],
                ["Terms & conditions", "/terms"],
                ["Guidelines", "/guidelines"],
                ["Cookie policy", "/cookies"],
              ],
            ],
          ].map(([title, items]) => (
            <div key={title}>
              <h4>{title}</h4>
              {items.map(([label, url]) => (
                <Link key={label} to={url}>
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </div>
        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()}{" "}
            {settings.brand?.name &&
            settings.brand.name !== "Keep in Touch" &&
            settings.brand.name !== "Kint"
              ? settings.brand.name
              : "Kit"}
          </span>
          <span>
            <Globe2 size={15} /> Warm, structured connection
          </span>
        </div>
      </footer>
    </div>
  );
}

function DualDeviceShowcase() {
  return (
    <div
      className="showcase-phones"
      aria-label="Preview of Keep in Touch chat list and conversation screens"
    >
      {/* Left phone: Chat List */}
      <motion.div
        className="mock-phone mock-list"
        initial={{ opacity: 0, y: 28, rotate: -2 }}
        animate={{ opacity: 1, y: 0, rotate: -2 }}
        transition={{ duration: 0.7, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mock-obsidian">
          <div className="mock-greet">
            <div>
              <small>Welcome Avery</small>
              <strong>Kit</strong>
            </div>
            <span className="mock-bell">
              <Bell size={12} />
            </span>
          </div>
          <div className="mock-story-label">
            <span>Active</span>
            <small>See all</small>
          </div>
          <div className="mock-stories">
            <span className="mock-story add">
              <i>
                <Plus size={12} />
              </i>
              <small>New</small>
            </span>
            {[
              ["M", "Maya", "tone-cream"],
              ["J", "Jules", "tone-lav"],
              ["R", "Rohan", "tone-mint"],
              ["S", "Sam", "tone-blush"],
            ].map(([init, name, tone]) => (
              <span className="mock-story" key={name}>
                <i className={tone}>{init}</i>
                <small>{name}</small>
              </span>
            ))}
          </div>
        </div>
        <div className="mock-sheet">
          <div className="mock-sheet-head">
            <b>Recent Chat</b>
            <span className="mock-cream-pill">
              <Archive size={9} /> Archive
            </span>
          </div>
          {[
            ["R", "Rohan Rao", "Sounds good, see you at 5!", "14:21", "tone-cream"],
            ["M", "Maya Lin", "Sent a voice note · 0:24", "13:08", "tone-lav"],
            ["D", "Design Crew", "Shall we lock the layout?", "11:45", "tone-mint"],
            ["S", "Sam Patel", "Thanks for sharing that!", "09:12", "tone-blush"],
          ].map(([init, name, msg, time, tone], idx) => (
            <div className={`mock-convo ${idx === 0 ? "is-top" : ""}`} key={name}>
              <span className={`mock-avatar ${tone}`}>{init}</span>
              <div className="mock-convo-copy">
                <b>{name}</b>
                <small>{msg}</small>
              </div>
              <div className="mock-convo-meta">
                <small>{time}</small>
                {idx === 0 && <CheckCheck size={10} />}
              </div>
            </div>
          ))}
          <div className="mock-dock">
            <span>
              <Phone size={11} />
              <small>Calls</small>
            </span>
            <span className="is-active">
              <i>
                <MessageCircle size={11} />
              </i>
              <small>Messages</small>
            </span>
            <span>
              <Users size={11} />
              <small>People</small>
            </span>
          </div>
        </div>
      </motion.div>

      {/* Right phone: Active Chat */}
      <motion.div
        className="mock-phone mock-thread"
        initial={{ opacity: 0, y: 38, rotate: 2 }}
        animate={{ opacity: 1, y: 0, rotate: 2 }}
        transition={{ duration: 0.75, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mock-obsidian mock-chat-head">
          <span className="mock-back">
            <ArrowLeft size={11} />
          </span>
          <span className="mock-avatar tone-cream">R</span>
          <div className="mock-peer">
            <b>Rohan Rao</b>
            <small>Online</small>
          </div>
          <Video size={12} />
        </div>
        <div className="mock-sheet mock-chat-sheet">
          <span className="mock-date-pill">Today</span>
          <div className="mock-msg in">Hey, heading to the studio shortly</div>
          <div className="mock-msg in">Want to review the prototype together?</div>
          <span className="mock-ts left">01:12</span>
          <div className="mock-msg out">Looks awesome!</div>
          <div className="mock-msg out">Give me 10 mins and I’ll call you</div>
          <span className="mock-ts right">01:23</span>
          <div className="mock-msg in">Perfect, I’ll be ready ✨</div>
          <span className="mock-ts left">01:24</span>
          <div className="mock-composer">
            <span className="mock-mic">
              <Mic size={11} />
            </span>
            <small>Message…</small>
            <span className="mock-send">
              <Send size={10} />
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export function Home() {
  const settings = useSelector((state) => state.settings);
  const questions =
    settings.faq?.map(({ question, answer }) => [question, answer]) || faq;

  return (
    <main className="home-main">
      {/* Full-Bleed Obsidian Espresso Hero */}
      <section className="obsidian-hero">
        <AmbientHero variant="hero" />
        <div className="wrap hero-grid-inner">
          <motion.div
            className="hero-copy"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="hero-badge">
              <Sparkles size={13} />
              <span>Warm, real-time communication</span>
            </div>
            <h1>
              {settings.home?.headline ||
                "Conversations that think, branch, and stay organized."}
            </h1>
            <p>
              {settings.home?.description ||
                "Kit brings real-time messaging, structured collaboration, voice and video calls, and effortless privacy into one calm obsidian-and-cream workspace."}
            </p>
            <div className="hero-actions">
              <motion.div whileTap={{ scale: 0.97 }}>
                <Link className="cream-pill-btn hero-cta" to="/register">
                  Get Started <ArrowRight size={18} />
                </Link>
              </motion.div>
              <Link className="hero-signin-link" to="/login">
                Sign in
              </Link>
            </div>
            <div className="hero-install-row">
              <InstallButton className="hero-install-btn" />
              <span>Works across desktop, iOS & Android</span>
            </div>
          </motion.div>

          <div className="hero-showcase-col">
            <DualDeviceShowcase />
          </div>
        </div>
      </section>

      {/* Bento Feature Grid on Clean White Sheet */}
      <section className="bento-section">
        <div className="wrap">
          <div className="section-title">
            <span className="lavender-chip">CONNECTED IN EVERY WAY</span>
            <h2>Everything you need. Zero clutter.</h2>
            <p>Tactile design paired with reliable real-time infrastructure.</p>
          </div>
          <div className="bento-grid">
            {features.map(([Icon, title, description], idx) => (
              <motion.article
                key={title}
                className={`bento-card bento-${idx}`}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.42, delay: (idx % 3) * 0.06 }}
              >
                <span className="bento-icon">
                  <Icon size={22} />
                </span>
                <h3>{title}</h3>
                <p>{description}</p>
              </motion.article>
            ))}
          </div>
          <div className="text-center mt-4">
            <Link to="/features" className="obsidian-pill-btn">
              Explore all features <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      {/* How It Works on Soft Alabaster */}
      <section className="how-band">
        <div className="wrap how-section">
          <div>
            <span className="cream-chip">HOW IT WORKS</span>
            <h2>From a hello to a real space.</h2>
            <p>
              Set up in under a minute with verified email, username discovery,
              and private invite links.
            </p>
          </div>
          <ol>
            {[
              [
                "Create your account",
                "Register and verify with a fast 6-digit email code.",
              ],
              [
                "Find your people",
                "Search usernames or share a personal invitation link.",
              ],
              [
                "Stay close, clearly",
                "Chat, share voice notes, jump into calls, and stay organized.",
              ],
            ].map(([title, body], i) => (
              <li key={title}>
                <span>0{i + 1}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="wrap faq-section">
        <div className="section-title">
          <h2>A few things you might wonder.</h2>
        </div>
        <div className="faq-list">
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <ChevronDown size={18} />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final Obsidian CTA Card */}
      <section className="wrap">
        <div className="cta-obsidian">
          <div>
            <h2>
              {settings.home?.callToAction ||
                "Don’t let distance get in the way."}
            </h2>
            <p>Make your next conversation calmer and clearer today.</p>
          </div>
          <Link className="cream-pill-btn hero-cta" to="/register">
            Get Started <ArrowRight size={18} />
          </Link>
        </div>
      </section>
    </main>
  );
}

function PageIntro({ title, description }) {
  return (
    <div className="page-intro">
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

export function Features() {
  const settings = useSelector((state) => state.settings.features);
  return (
    <main className="wrap content-page">
      <PageIntro
        title={settings?.title || "A better way to keep in touch"}
        description={
          settings?.description ||
          "Explore the communication tools available to you."
        }
      />
      <div className="bento-grid">
        {[
          ...features,
          [
            Mic,
            "Voice messages",
            "Record, preview, and share crisp voice notes directly inside your composer.",
          ],
          [
            FileText,
            "Document sharing",
            "Share PDFs, Office files, and text docs safely with magic-byte validation.",
          ],
          [
            Heart,
            "Friend invitations",
            "Share a personal link and connect by mutual consent.",
          ],
          [
            Bell,
            "Notifications",
            "Stay updated with in-app Dynamic Island alerts and Web Push.",
          ],
          [
            LockKeyhole,
            "Device management",
            "Review active login sessions and revoke access anytime.",
          ],
        ].map(([Icon, title, body], i) => (
          <article
            className="bento-card"
            id={i === 0 ? "messaging" : i === 1 ? "calling" : undefined}
            key={title}
          >
            <span className="bento-icon">
              <Icon size={22} />
            </span>
            <h3>{title}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </main>
  );
}

export function About() {
  const about = useSelector((state) => state.settings.about);
  return (
    <main className="wrap content-page">
      <PageIntro
        title="The people who matter, closer."
        description={
          about?.description ||
          "Keep in Touch is an independent communication platform created to make everyday connections easier."
        }
      />
      <section className="article-grid">
        <article id="mission">
          <h2>Our mission</h2>
          <p>
            {about?.mission ||
              "Make meaningful communication accessible and simple, with practical tools for conversations, calls and shared memories."}
          </p>
        </article>
        <article>
          <h2>Our vision</h2>
          <p>
            {about?.vision ||
              "A connected world where distance no longer prevents people from being present for each other."}
          </p>
        </article>
        <article>
          <h2>Our approach to privacy</h2>
          <p>
            Give people control of who can contact them, how their information
            appears and which devices access their account.
          </p>
        </article>
        <article>
          <h2>Our future direction</h2>
          <p>
            {about?.future ||
              "Keep building on a dependable communication foundation, guided by how people actually use it."}
          </p>
        </article>
      </section>
    </main>
  );
}

export function Security() {
  return (
    <main className="wrap content-page">
      <PageIntro
        title="Your privacy, your choice."
        description="Understand the controls and protections built into Keep in Touch."
      />
      <div className="article-grid">
        {[
          [
            "Know your account is yours",
            "Email verification and hashed passwords protect account access.",
          ],
          [
            "Manage your sessions",
            "Review and revoke device sessions at any time.",
          ],
          [
            "Decide who can contact you",
            "Profile visibility, connection requests, calls and read receipts are configurable.",
          ],
          [
            "Private attachments",
            "Conversation attachments require authorization and use expiring media access links.",
          ],
          [
            "Calling transport",
            "WebRTC encrypts call media in transit. Text messages are stored on our servers.",
          ],
          [
            "Your data",
            "Delete your account using security settings. Shared messages may remain for their recipients.",
          ],
        ].map(([title, body]) => (
          <article key={title}>
            <ShieldCheck size={25} />
            <h2>{title}</h2>
            <p>{body}</p>
          </article>
        ))}
      </div>
      <Link to="/privacy" className="text-link">
        Read our privacy policy <ArrowRight size={16} />
      </Link>
    </main>
  );
}

export function Contact() {
  const support = useSelector((state) => state.settings.brand?.support);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await request(
        "post",
        "/public/contact",
        Object.fromEntries(new FormData(event.currentTarget)),
      );
      setResult(
        `Your inquiry was received. Reference: ${res.reference}${res.confirmationSent ? "" : " The confirmation email could not be sent."}`,
      );
      event.target.reset();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap content-page">
      <PageIntro
        title="Let's talk."
        description="Questions, feedback, or something that isn't working? Send us a message."
      />
      {support && (
        <p className="text-center">
          Email support at <a href={`mailto:${support}`}>{support}</a>.
        </p>
      )}
      <form className="form-card contact-form" onSubmit={submit}>
        <Field label="Full name" name="name" required />
        <Field label="Email address" type="email" name="email" required />
        <Field label="Subject" name="subject" required />
        <Field label="Inquiry category">
          <select name="category" className="form-select">
            {[
              "General inquiry",
              "Technical support",
              "Account issue",
              "Privacy and security",
              "Bug report",
              "Feature suggestion",
              "Other",
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
        <Field label="Message">
          <textarea
            className="form-control"
            name="message"
            minLength={10}
            rows={6}
            required
          />
        </Field>
        <input
          name="website"
          className="d-none"
          tabIndex={-1}
          autoComplete="off"
        />
        <button className="obsidian-pill-btn w-100" disabled={busy}>
          {busy ? "Sending…" : "Send message"} <Send size={16} />
        </button>
        {result && (
          <p role="status" className="success-text mt-3 mb-0">
            {result}
          </p>
        )}
      </form>
    </main>
  );
}

export function Help() {
  const configured = useSelector((state) => state.settings.faq);
  const [articles, setArticles] = useState([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    request("get", "/public/articles").then(setArticles).catch(showError);
  }, []);
  const defaults = (
    configured?.map(({ question, answer }) => [question, answer]) || faq
  ).map(([title, body]) => ({
    title,
    body,
    category: "Getting started",
  }));
  defaults.push(
    {
      category: "Account and registration",
      title: "I haven't received my verification code",
      body: "Check your spam folder and the address you entered. Wait 60 seconds before resending. Codes expire after five minutes.",
    },
    {
      category: "Messaging",
      title: "How do I edit or delete a message?",
      body: "Open the message actions menu to edit your own text, remove a message for yourself or delete your own message for everyone.",
    },
    {
      category: "Voice and video calls",
      title: "Why can't I connect a call?",
      body: "Check microphone and camera permissions, network connectivity, and whether your connection is available. Some networks require TURN relay connectivity.",
    },
    {
      category: "Media sharing",
      title: "Which files can I share?",
      body: "Use the attachment button to share supported pictures, videos, audio and PDF, text or modern Office documents. Upload limits depend on platform configuration.",
    },
    {
      category: "Connections and invitations",
      title: "How do I invite a friend?",
      body: "Open Connections and select Invite a friend. Copy or share the invitation link. Your friend reviews the invitation after verifying their account.",
    },
    {
      category: "Groups",
      title: "How do I manage a group?",
      body: "Open the conversation details panel to view members and group settings. Administrators can manage members and permissions.",
    },
    {
      category: "Privacy and security",
      title: "How can I revoke an active device?",
      body: "In Settings, open Sessions to review your login sessions and revoke devices you no longer use.",
    },
    {
      category: "PWA installation",
      title: "Where can I install the application?",
      body: "Use Install app where supported, or consult the device-specific instructions on the installation page.",
    },
    {
      category: "Troubleshooting",
      title: "What can I do when I am offline?",
      body: "Reconnect to the internet to send messages and make calls. The installed app can load its saved interface while offline.",
    },
  );
  const filtered = [...defaults, ...articles].filter((row) =>
    `${row.title} ${row.body} ${row.category}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <main className="wrap content-page">
      <PageIntro
        title="How can we help?"
        description="Find answers about your account and conversations."
      />
      <div className="search-box pill-search help-search">
        <Search size={18} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search help articles"
          aria-label="Search help articles"
        />
      </div>
      <div className="faq-list">
        {filtered.map((row, i) => (
          <details key={row._id || i}>
            <summary>
              {row.title}
              <ChevronDown size={18} />
            </summary>
            <p className="muted">{row.category}</p>
            <p>{row.body}</p>
          </details>
        ))}
        {!filtered.length && <p>No matching articles.</p>}
      </div>
      <Link to="/contact" className="text-link">
        Contact support <ArrowRight size={16} />
      </Link>
    </main>
  );
}

export function Install() {
  return (
    <main className="wrap content-page">
      <PageIntro
        title="Keep in Touch, wherever you go."
        description="Install the web application on your device for quick access."
      />
      <InstallButton instructions />
      <div className="article-grid">
        {[
          [
            "Android App (.apk)",
            "Tap Download Android App (.apk) above to install the native Android app with mobile screen sharing support.",
          ],
          [
            "Android (PWA)",
            "Open the site in Chrome, tap the menu and choose Install app or Add to Home screen.",
          ],
          [
            "iPhone and iPad",
            "Open in Safari, use the Share menu, and choose Add to Home Screen.",
          ],
          [
            "Windows",
            "In a supported browser, use the install icon in the address bar or the browser menu.",
          ],
          [
            "macOS",
            "Use the browser installation option where available, or Add to Dock in Safari.",
          ],
        ].map(([title, body]) => (
          <article key={title}>
            <MonitorSmartphone />
            <h2>{title}</h2>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </main>
  );
}

export function Status() {
  const [data, setData] = useState(null);
  useEffect(() => {
    request("get", "/public/status").then(setData).catch(showError);
  }, []);
  return (
    <main className="wrap content-page">
      <PageIntro
        title="System status"
        description="Current service health and published incidents."
      />
      {!data ? (
        <Busy />
      ) : (
        <>
          <div className="status-list">
            {Object.entries(data)
              .filter(([key]) => key !== "incidents")
              .map(([key, value]) => (
                <div key={key}>
                  <span>{key}</span>
                  <span
                    className={
                      value === "operational" ? "success-text" : "muted"
                    }
                  >
                    <Wifi size={17} /> {value}
                  </span>
                </div>
              ))}
          </div>
          <h2>Incident history</h2>
          {data.incidents.map((row) => (
            <article className="bento-card mb-3" key={row._id}>
              <h3>{row.title}</h3>
              <p>{row.detail}</p>
              <small>{row.status}</small>
            </article>
          ))}
          {!data.incidents.length && <p>No published incidents.</p>}
        </>
      )}
    </main>
  );
}

const policies = {
  privacy: [
    "Privacy Policy",
    "We collect account information, session data, communications and files you choose to share. Phone numbers are private by default. Message data is stored to make messaging available. Profile settings control visibility. Authorized administrators may review reports and explicitly submitted evidence. You may request deletion through account settings.",
  ],
  terms: [
    "Terms and Conditions",
    "You must use the service lawfully and respect other users. Keep your credentials secure. Account access may be restricted for abuse. Service availability may vary.",
  ],
  guidelines: [
    "Community Guidelines",
    "Treat others respectfully. Do not engage in harassment, spam, impersonation, threats or sharing unlawful material. Report abuse using the reporting tools.",
  ],
  cookies: [
    "Cookie Policy",
    "The refresh session cookie supports authentication. Local storage remembers appearance settings. The service worker stores application shell resources.",
  ],
  deletion: [
    "Account Deletion",
    "Open Settings and reauthenticate. Confirm deletion to remove personal profile information and revoke sessions. Shared messages may remain accessible to their recipients.",
  ],
};

export function PolicyPage({ slug }) {
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    if (slug !== "deletion")
      request("get", `/public/policy/${slug}`)
        .then(setPolicy)
        .catch(() => {});
  }, [slug]);
  const [title, body] = policies[slug];
  return (
    <main className="wrap content-page legal-page">
      <PageIntro
        title={policy?.title || title}
        description={
          policy
            ? `Effective ${new Date(policy.effectiveAt).toLocaleDateString()}`
            : "Draft for review before public deployment"
        }
      />
      <p>{policy?.body || body}</p>
    </main>
  );
}

export function SystemPage({
  title = "Page not found",
  message = "The page you requested could not be found.",
}) {
  return (
    <main className="system-page system-obsidian">
      <AmbientHero variant="auth" />
      <div className="system-card">
        <Brand />
        <h1>{title}</h1>
        <p>{message}</p>
        <Link to="/" className="cream-pill-btn">
          Back to home
        </Link>
      </div>
    </main>
  );
}

export function PublicProfile() {
  const { username } = useParams();
  const current = useSelector((state) => state.user);
  const [person, setPerson] = useState(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    request("get", `/public/profile/${username}`)
      .then(setPerson)
      .catch(() => setError("Profile unavailable"));
  }, [username]);
  return (
    <main className="wrap content-page">
      <div className="public-profile form-card">
        {error ? (
          <p role="alert">{error}</p>
        ) : person ? (
          <>
            <Avatar person={person} size={84} />
            <h1>{person.name}</h1>
            <p>@{person.username}</p>
            <p>{person.about}</p>
            {current?._id === person._id ? (
              <Link to="/app/profile" className="obsidian-pill-btn">
                Edit your profile
              </Link>
            ) : current ? (
              <button
                disabled={sent}
                className="cream-pill-btn"
                onClick={() =>
                  request("post", "/users/connections", { user: person._id })
                    .then(() => setSent(true))
                    .catch(showError)
                }
              >
                {sent ? "Request sent" : "Connect"}
              </button>
            ) : (
              <Link className="cream-pill-btn" to="/login">
                Sign in to connect
              </Link>
            )}
          </>
        ) : (
          <Busy />
        )}
      </div>
    </main>
  );
}
