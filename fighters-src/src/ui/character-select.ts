import type { Difficulty } from "../ai/cpu-controller";
import type { FightMode } from "../app/fight-scene";
import { ROSTER } from "../characters/character-registry";
import type { CharacterDef } from "../combat/types";
import { ARENAS, type ArenaDef } from "../data/arenas/arenas";
import { assetUrl } from "../engine/asset-loader";
import { h, type MenuAction, type Screen } from "./dom";
import { keyHints } from "./main-menu";

export interface SelectResult {
  p1: CharacterDef;
  p2: CharacterDef;
  arena: ArenaDef;
  difficulty: Difficulty;
}

export interface SelectHandlers {
  hover(def: CharacterDef | null, slot: 0 | 1): void;
  start(r: SelectResult): void;
  back(): void;
  moveList(id: string): void;
}

const MODE_LABEL: Record<FightMode, string> = {
  cpu: "Fight the CPU",
  versus: "Versus",
  training: "Training",
};

/** Five-cell segmented meter (0..1) */
function cells(v: number): HTMLElement {
  const n = Math.max(1, Math.min(5, Math.round(v * 5)));
  return h(
    "span.cells",
    { "aria-label": `${n} of 5` },
    ...Array.from({ length: 5 }, (_, i) => h(i < n ? "i.on" : "i")),
  );
}

function stats(c: CharacterDef): HTMLElement {
  const s = c.stats;
  const norm = (v: number, lo: number, hi: number) =>
    Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const rows: Array<[string, number]> = [
    ["Health", norm(s.health, 860, 1160)],
    ["Speed", norm(s.walkSpeed, 0.03, 0.057)],
    ["Power", norm(s.attack * (c.normals[2].damage / 76), 0.86, 1.2)],
    [
      "Reach",
      norm(
        c.normals[4].hitboxes[0].box.x + c.normals[4].hitboxes[0].box.w / 2,
        0.9,
        1.3,
      ),
    ],
  ];
  return h(
    "dl.stats",
    {},
    ...rows.flatMap(([k, v]) => [
      h("dt", {}, k),
      h("dd", {}, cells(0.15 + v * 0.85)),
    ]),
  );
}

/* ------------------------------------------------------------------ art layout (wide screens) */

/** The "choose your fighter" artwork and the spots on it, in its own pixels. */
const CS_W = 1376;
const CS_H = 768;
const csBox = (b: [number, number, number, number]) =>
  `left:${((b[0] / CS_W) * 100).toFixed(3)}%;top:${((b[1] / CS_H) * 100).toFixed(3)}%;width:${(((b[2] - b[0]) / CS_W) * 100).toFixed(3)}%;height:${(((b[3] - b[1]) / CS_H) * 100).toFixed(3)}%`;
/** banner dividers along the bottom (y 468) and top (y 165) edges of the painted fighter banners */
const BANNER_BOT = [0, 178, 345, 503, 668, 835, 1000, 1170, 1340];
const BANNER_TOP = [0, 215, 378, 545, 705, 870, 1040, 1205, 1376];
/** name colours as painted on the banners */
const NAME_COLOR: Record<string, string> = {
  fox: "#b8ff2e",
  nyx: "#e07bff",
  orin: "#ffd36a",
  bastion: "#ff9d2e",
  mira: "#ff92d9",
  null: "#a65cff",
  pip: "#ffe45a",
  nova: "#c6ff3a",
};

/** A slanted outline (parallelogram) that glows around a banner or thumbnail. */
function slantOutline(
  w: number,
  hgt: number,
  topLeft: number,
  botRight: number,
): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "cs-outline");
  svg.setAttribute("aria-hidden", "true");
  const poly = document.createElementNS(NS, "polygon");
  poly.setAttribute(
    "points",
    `${topLeft},1 ${w - 1},1 ${botRight},${hgt - 1} 1,${hgt - 1}`,
  );
  poly.setAttribute("vector-effect", "non-scaling-stroke");
  svg.appendChild(poly);
  return svg;
}

function csStats(c: CharacterDef): Array<[string, number]> {
  const s = c.stats;
  const norm = (v: number, lo: number, hi: number) =>
    Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return [
    ["Power", norm(s.attack * (c.normals[2].damage / 76), 0.86, 1.2)],
    ["Speed", norm(s.walkSpeed, 0.03, 0.057)],
    ["Defense", norm(s.health / s.defense, 860, 1280)],
    ["Technique", norm(c.specials.length + c.supers.length, 4, 11)],
  ].map(([k, v]) => [k as string, 0.18 + (v as number) * 0.8]);
}

export function characterSelect(
  mode: FightMode,
  defaults: { difficulty: Difficulty; arena: string; focus?: string; stages?: ArenaDef[]; label?: string },
  hd: SelectHandlers,
): Screen {
  let phase: "p1" | "p2" | "setup" = "p1";
  let p1: CharacterDef | null = null;
  let p2: CharacterDef | null = null;
  let difficulty = defaults.difficulty;
  const stages = defaults.stages ?? ARENAS;
  let arena = stages.find((a) => a.id === defaults.arena) ?? stages[0];
  const p2Label =
    mode === "versus"
      ? "Player 2"
      : mode === "training"
        ? "Training dummy"
        : "CPU";

  const wide =
    window.matchMedia?.("(min-aspect-ratio: 13/10)").matches ?? false;
  // hovering moves the selection only after the pointer really moves: the screen appearing under a
  // resting cursor must not steal the keyboard selection from the first fighter
  let pointerArmed = false;
  let lastPos: [number, number] | null = null;
  const moved = (e: PointerEvent) => {
    if (
      !pointerArmed &&
      lastPos &&
      (lastPos[0] !== e.clientX || lastPos[1] !== e.clientY)
    )
      pointerArmed = true;
    lastPos = [e.clientX, e.clientY];
    return pointerArmed;
  };
  const faceUrl = (id: string) => assetUrl(`assets/ui/faces/${id}.webp`);
  const prompt = h("h2.select-prompt", { "aria-live": "polite" });
  const sides = [0, 1].map((i) => h(`aside.pick.pick-${i}`, {})) as [
    HTMLElement,
    HTMLElement,
  ];
  const roster = h("div.roster", { role: "listbox", "aria-label": "Fighters" });
  const setupPanel = h("div.setup-panel", { hidden: true });

  const tile = (c: CharacterDef, i: number) => {
    const attrs = {
      "data-nav": true,
      "data-id": c.id,
      role: "option",
      "aria-label": c.displayName,
      style: `--c:${c.color}`,
      onclick: () => pick(c),
      onfocus: () => hover(c),
      onmouseenter: () => (wide ? undefined : hover(c)),
      onpointermove: (ev: Event) => {
        const e = ev as PointerEvent;
        const t = e.currentTarget as HTMLElement;
        if (wide && moved(e) && document.activeElement !== t)
          t.focus({ preventScroll: true });
      },
    };
    if (!wide)
      return h(
        "button.banner",
        attrs,
        h("img", { src: faceUrl(c.id), alt: "" }),
        h("span.banner-name", {}, c.displayName),
      );
    // painted-style thumbnail on the artwork's strip: slanted frame, glows when focused
    const x0 = 334 + 88.5 * i;
    return h(
      "button.banner.cs-thumb",
      { ...attrs, style: `--c:${c.color};${csBox([x0, 487, x0 + 101, 588])}` },
      h(
        "span.cs-thumb-img",
        {},
        h("img", { src: faceUrl(c.id), alt: "", draggable: "false" }),
      ),
      slantOutline(101, 101, 15, 86),
      h("span.cs-tag", {}),
    );
  };
  ROSTER.forEach((c, i) => roster.append(tile(c, i)));
  const randomPick = () => {
    const c = ROSTER[Math.floor(Math.random() * ROSTER.length)];
    if (phase === "setup") return;
    hover(c);
    pick(c);
  };
  if (!wide)
    roster.append(
      h(
        "button.banner.banner-random",
        {
          "data-nav": true,
          "aria-label": "Random fighter",
          onclick: randomPick,
        },
        h("span.banner-q", { "aria-hidden": "true" }, "?"),
        h("span.banner-name", {}, "Random"),
      ),
    );

  // ---- art layout pieces: big banners, info panel, phase chip
  const banners = ROSTER.map((c, i) => {
    const b0 = BANNER_BOT[i];
    const w = BANNER_TOP[i + 1] - b0;
    const tl = BANNER_TOP[i] - b0;
    const br = BANNER_BOT[i + 1] - b0;
    return h(
      "button.cs-banner",
      {
        tabindex: "-1",
        "data-fid": c.id,
        "aria-label": c.displayName,
        style: `${csBox([b0, 165, BANNER_TOP[i + 1], 468])};clip-path:polygon(${((tl / w) * 100).toFixed(2)}% 0,100% 0,${((br / w) * 100).toFixed(2)}% 100%,0 100%)`,
        onclick: () => pick(c),
        onpointermove: (ev: Event) => {
          const e = ev as PointerEvent;
          const t = roster.querySelector<HTMLElement>(
            `.cs-thumb[data-id="${c.id}"]`,
          );
          if (
            phase !== "setup" &&
            moved(e) &&
            t &&
            document.activeElement !== t
          )
            t.focus({ preventScroll: true });
        },
      },
      slantOutline(w, 303, tl, br),
      h("span.cs-tag", {}),
    );
  });
  const infoName = h("b.cs-name", {});
  const infoTitle = h("span.cs-title", {});
  const infoEmblem = h("img.cs-emblem", {
    alt: "",
    draggable: "false",
  }) as HTMLImageElement;
  const bars = [
    [141, 565, 269, 574],
    [138, 586, 264, 595],
    [135, 609, 260, 618],
    [131, 631, 256, 640],
  ].map((b) =>
    h(
      "span.cs-bar",
      { style: csBox(b as [number, number, number, number]) },
      h("i", {}),
    ),
  );
  const spIcon = h("img", { alt: "", draggable: "false" }) as HTMLImageElement;
  const spName = h("b.cs-sp-name", {});
  let shown: CharacterDef = ROSTER[0];
  const info = h(
    "div.cs-info",
    { "aria-live": "polite" },
    h("span.cs-name-wrap", { style: csBox([48, 484, 210, 531]) }, infoName),
    h(
      "span.cs-emblem-wrap",
      { style: csBox([214, 480, 292, 534]) },
      infoEmblem,
    ),
    h("span.cs-title-wrap", { style: csBox([46, 531, 300, 552]) }, infoTitle),
    ...bars,
    h(
      "button.cs-special",
      {
        style: csBox([28, 648, 300, 708]),
        "aria-label": "Move list",
        title: "See the move list",
        onclick: () => hd.moveList(shown.id),
      },
      h(
        "span.cs-sp-icon",
        { style: `left:${((5 / 272) * 100).toFixed(2)}%` },
        spIcon,
      ),
      h("span.cs-sp-text", {}, spName),
    ),
  );
  const chip = h("p.cs-chip", { style: csBox([1120, 80, 1366, 112]) });
  const showInfo = (c: CharacterDef) => {
    shown = c;
    infoName.textContent = c.displayName;
    infoName.style.color = NAME_COLOR[c.id] ?? c.color;
    infoTitle.textContent = c.title;
    infoEmblem.src = faceUrl(c.id);
    csStats(c).forEach(([k, v], i) => {
      bars[i].setAttribute("aria-label", `${k} ${Math.round(v * 10)} of 10`);
      (bars[i].firstChild as HTMLElement).style.width =
        `${(v * 100).toFixed(0)}%`;
    });
    spIcon.src = faceUrl(c.id);
    spName.textContent = c.specials[0]?.name ?? c.supers[0]?.name ?? "";
  };
  const markHover = (id: string | null) => {
    for (const b of [
      ...banners,
      ...roster.querySelectorAll<HTMLElement>(".cs-thumb"),
    ])
      b.classList.toggle("is-hover", (b.dataset.fid ?? b.dataset.id) === id);
  };

  function renderSide(slot: 0 | 1, c: CharacterDef | null, locked: boolean) {
    if (wide) {
      if (c) {
        showInfo(c);
        markHover(c.id);
      }
      return;
    }
    const side = sides[slot];
    const who = slot === 0 ? "Player 1" : p2Label;
    if (!c) {
      side.style.removeProperty("--c");
      side.replaceChildren(
        h("p.side-player", {}, who),
        h(
          "p.side-wait",
          {},
          slot === 1 && phase === "p1"
            ? "Waiting for player 1"
            : "Choose a fighter",
        ),
      );
      side.dataset.state = "empty";
      return;
    }
    side.style.setProperty("--c", c.color);
    side.dataset.state = locked ? "locked" : "browsing";
    side.replaceChildren(
      h("div.side-word", { "aria-hidden": "true" }, c.displayName),
      h(
        "div.side-card",
        {},
        h(
          "p.side-player",
          {},
          who,
          locked ? h("span.ready-tag", {}, "Ready") : "",
        ),
        h("h3.side-name", {}, c.displayName),
        h("p.side-title", {}, c.title),
        h("p.side-style", {}, c.style),
        stats(c),
        h(
          "button.text-btn",
          { "data-nav": true, onclick: () => hd.moveList(c.id) },
          `${c.displayName} move list`,
        ),
      ),
    );
  }

  function hover(c: CharacterDef) {
    if (phase === "setup") return;
    const slot = phase === "p1" ? 0 : 1;
    hd.hover(c, slot);
    renderSide(slot, c, false);
  }

  function update() {
    prompt.textContent =
      phase === "p1"
        ? "Player 1, choose your fighter"
        : phase === "p2"
          ? `${p2Label}: choose a fighter`
          : "Choose the stage";
    const p2Tag =
      mode === "versus" ? "2P" : mode === "training" ? "Dummy" : "CPU";
    for (const b of [
      ...roster.querySelectorAll<HTMLElement>(".banner"),
      ...banners,
    ]) {
      const id = b.dataset.id ?? b.dataset.fid;
      const one = !!p1 && id === p1.id;
      const two = !!p2 && phase === "setup" && id === p2.id;
      b.classList.toggle("picked-p1", one);
      b.classList.toggle("picked-p2", two);
      const tag = b.querySelector(".cs-tag");
      if (tag)
        tag.textContent =
          one && two ? `1P · ${p2Tag}` : one ? "1P" : two ? p2Tag : "";
    }
    chip.textContent =
      phase === "p1"
        ? "Player 1 · choose"
        : phase === "p2"
          ? `${p2Label} · choose`
          : "Stage and start";
    el.dataset.phase = phase;
  }

  function pick(c: CharacterDef) {
    if (phase === "p1") {
      p1 = c;
      hd.hover(c, 0);
      renderSide(0, c, true);
      phase = "p2";
      renderSide(1, null, false);
      update();
      return;
    }
    if (phase === "p2") {
      p2 = c;
      hd.hover(c, 1);
      renderSide(1, c, true);
      phase = "setup";
      showSetup();
      update();
    }
  }

  function segmented<T extends string>(
    label: string,
    values: Array<[T, string]>,
    get: () => T,
    set: (v: T) => void,
  ) {
    return h(
      "div.setup-row",
      { role: "group", "aria-label": label },
      h("span.setup-label", {}, label),
      h(
        "div.segmented",
        {},
        ...values.map(([v, text]) =>
          h(
            "button.seg",
            {
              "data-nav": true,
              "aria-pressed": String(get() === v),
              onclick: (e: Event) => {
                set(v);
                (e.currentTarget as HTMLElement)
                  .parentElement!.querySelectorAll(".seg")
                  .forEach((x) =>
                    x.setAttribute(
                      "aria-pressed",
                      String(x === e.currentTarget),
                    ),
                  );
              },
            },
            text,
          ),
        ),
      ),
    );
  }

  function showSetup() {
    const stageRow = h(
      "div.setup-row.stages",
      { role: "group", "aria-label": "Stage" },
      h("span.setup-label", {}, "Stage"),
      h(
        "div.stage-cards",
        {},
        ...stages.map((a) =>
          h(
            "button.arena-card",
            {
              "data-nav": true,
              "aria-pressed": String(a.id === arena.id),
              style: `--swatch:${a.swatch.replace(/url\('([^']+)'\)/, (_m: string, u: string) => `url('${new URL(assetUrl(u), document.baseURI).href}')`)}`,
              onclick: (e: Event) => {
                arena = a;
                (e.currentTarget as HTMLElement)
                  .parentElement!.querySelectorAll(".arena-card")
                  .forEach((x) =>
                    x.setAttribute(
                      "aria-pressed",
                      String(x === e.currentTarget),
                    ),
                  );
              },
            },
            h("span.arena-name", {}, a.name),
            h("span.arena-desc", {}, a.description),
          ),
        ),
      ),
    );
    const go = h(
      "button.cta",
      {
        "data-nav": true,
        id: "start-fight",
        onclick: () => hd.start({ p1: p1!, p2: p2!, arena, difficulty }),
      },
      mode === "training" ? "Start training" : "Start fight",
    );
    setupPanel.replaceChildren(
      stageRow,
      h(
        "div.setup-bottom",
        {},
        mode === "cpu"
          ? segmented<Difficulty>(
              "CPU difficulty",
              [
                ["easy", "Easy"],
                ["normal", "Normal"],
                ["hard", "Hard"],
              ],
              () => difficulty,
              (v) => (difficulty = v),
            )
          : h("span", {}),
        go,
      ),
    );
    setupPanel.hidden = false;
    if (wide) {
      setupPanel.prepend(
        h(
          "div.cs-setup-head",
          {},
          h("h3", {}, "Ready to fight?"),
          h("p", {}, `${p1!.displayName} vs ${p2!.displayName}`),
        ),
      );
      el.classList.add("setup-open");
    } else roster.hidden = true;
    go.focus();
  }

  function back() {
    if (phase === "setup") {
      phase = "p2";
      p2 = null;
      setupPanel.hidden = true;
      el.classList.remove("setup-open");
      roster.hidden = false;
      renderSide(1, null, false);
      update();
      (roster.querySelector(".banner") as HTMLElement | null)?.focus();
      return;
    }
    if (phase === "p2") {
      phase = "p1";
      p1 = null;
      hd.hover(null, 1);
      renderSide(1, null, false);
      update();
      (roster.querySelector(".banner") as HTMLElement | null)?.focus();
      return;
    }
    hd.back();
  }

  const focused = () =>
    (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
      ".cs-thumb",
    );
  const confirm = () => {
    if (phase === "setup") {
      (setupPanel.querySelector("#start-fight") as HTMLElement | null)?.click();
      return;
    }
    const id =
      focused()?.dataset.id ??
      roster.querySelector<HTMLElement>(".cs-thumb.is-hover")?.dataset.id;
    const c = ROSTER.find((x) => x.id === id) ?? shown;
    pick(c);
  };
  const hot = (
    id: string,
    label: string,
    box: [number, number, number, number],
    run: () => void,
    cls = "",
  ) =>
    h(`button.cs-hot${cls}`, {
      "data-nav": true,
      id,
      "aria-label": label,
      title: label,
      style: csBox(box),
      onclick: run,
    });
  const el = wide
    ? h(
        "section.screen.select-screen.cs-art",
        { style: `--cs-art:url('${new URL(assetUrl("assets/ui/select-art.webp"), document.baseURI).href}')` },
        h(
          "div.cs-stage",
          {},
          h("img.cs-img", {
            src: assetUrl("assets/ui/select-art.webp"),
            alt: "",
            draggable: "false",
          }),
          prompt,
          ...banners,
          info,
          roster,
          chip,
          hot(
            "select-ready",
            "Ready to fight",
            [1072, 500, 1372, 698],
            confirm,
            ".cs-ready",
          ),
          hot(
            "select-confirm",
            "Confirm",
            [566, 712, 680, 748],
            confirm,
            ".cs-hint",
          ),
          hot(
            "select-back",
            "Back",
            [696, 712, 796, 748],
            () => back(),
            ".cs-hint",
          ),
          hot(
            "select-random",
            "Random fighter",
            [812, 712, 936, 748],
            randomPick,
            ".cs-hint",
          ),
        ),
        h("div.cs-setup-back", { onclick: () => back() }),
        setupPanel,
      )
    : h(
        "section.screen.select-screen",
        {},
        h(
          "header.select-top",
          {},
          h("button.back-btn", { "data-nav": true, onclick: back }, "Back"),
          prompt,
          h("span.mode-tag", {}, defaults.label ?? MODE_LABEL[mode]),
        ),
        sides[0],
        sides[1],
        h("div.select-bottom", {}, roster, setupPanel),
        h(
          "footer.select-foot",
          {},
          keyHints([
            [["Q", "D"], "Browse"],
            [["Enter"], "Choose"],
            [["Esc"], "Back"],
          ]),
        ),
      );
  if (wide) roster.classList.add("cs-roster");
  el.addEventListener("pointermove", (e) => moved(e));
  renderSide(0, null, false);
  renderSide(1, null, false);
  update();
  let lastFocus: HTMLElement | null = null;
  el.addEventListener("focusin", (e) => (lastFocus = e.target as HTMLElement));
  return {
    el,
    mounted() {
      // returning from the move list: restore focus instead of resetting the screen
      if (lastFocus && el.contains(lastFocus)) {
        lastFocus.focus();
        return;
      }
      const start = ROSTER.find((c) => c.id === defaults.focus) ?? ROSTER[0];
      const first = (roster.querySelector(`.banner[data-id="${start.id}"]`) ??
        roster.querySelector(".banner")) as HTMLElement;
      first.focus();
      hover(start);
    },
    onAction(_a: MenuAction) {
      return false;
    },
    onBack: back,
  };
}
