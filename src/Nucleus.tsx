import { useEffect, useState } from "react";

function greeting() {
  const hour = new Date().getHours();
  return hour < 5 || hour >= 18 ? "Boa noite." : hour < 12 ? "Bom dia." : "Boa tarde.";
}

export function Greeting() {
  const [text, setText] = useState(greeting);
  useEffect(() => {
    const id = window.setInterval(() => setText(greeting()), 60000);
    return () => window.clearInterval(id);
  }, []);
  return <h1>{text}</h1>;
}

// A continuous wash of light behind the native dialog. The dialog alone owns input.
export function Projection() {
  return (
    <svg className="nucleus-light" viewBox="0 0 800 500" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <radialGradient id="plasma-fill" cx="5%" cy="50%" r="95%">
          <stop stopColor="currentColor" stopOpacity=".48" />
          <stop offset=".18" stopColor="#136089" stopOpacity=".58" />
          <stop offset=".56" stopColor="#06304b" stopOpacity=".55" />
          <stop offset="1" stopColor="#031823" stopOpacity=".15" />
        </radialGradient>
        <linearGradient id="plasma-edge">
          <stop stopColor="currentColor" stopOpacity=".95" />
          <stop offset=".42" stopColor="currentColor" stopOpacity=".13" />
          <stop offset=".78" stopColor="#169bc5" stopOpacity=".28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <path id="plasma-shape" d="M0 250 C176 228 72 38 269 34 S579 130 744 24 Q866 235 763 319 C690 489 523 409 356 464 S139 278 0 250Z" />
      </defs>
      <use href="#plasma-shape" fill="none" stroke="url(#plasma-edge)" strokeWidth="15" opacity=".58" style={{filter:"blur(13px)"}} />
      <use href="#plasma-shape" fill="url(#plasma-fill)" stroke="url(#plasma-edge)" />
      <path d="M0 250 C170 253 91 129 235 54 S520 76 707 35 M0 250 C150 253 139 452 347 456 S618 437 745 323"
        stroke="url(#plasma-edge)" strokeOpacity=".4" fill="none" />
      <path d="M0 250 Q100 226 169 110 Q117 256 0 250" fill="url(#plasma-edge)" opacity=".27" />
    </svg>
  );
}
