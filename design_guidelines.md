# Design Guidelines for PuntersForecast

## Design Approach
**Retro Terminal Aesthetic** - This project has explicit design requirements that must be followed precisely. The entire application uses a minimalist, terminal-inspired monochrome interface.

## Core Design Elements

### A. Color Palette

**Base Colors (Dark Mode Only):**
- Background: `#000000` (pure black)
- Primary text: `#FFFFFF` (white)
- Secondary text: `#CCCCCC` (light gray)

**Rank Tag Colors (Vibrant Scheme):**

*Dark Mode (black background):*
- Rookie: Bright cyan `hsl(200 95% 65%)`
- Challenger: Bright purple `hsl(280 95% 70%)`
- Elite: Bright orange `hsl(25 95% 65%)`
- Master: Bright green `hsl(140 95% 60%)`
- Legend: Bright red/pink `hsl(350 95% 65%)`
- Oracle: Gold `hsl(43 74% 55%)`
- Admin: White `hsl(0 0% 100%)`

*Light Mode (white background):*
- Rookie: Dark cyan `hsl(200 95% 40%)`
- Challenger: Dark purple `hsl(280 95% 45%)`
- Elite: Dark orange `hsl(25 95% 45%)`
- Master: Dark green `hsl(140 95% 40%)`
- Legend: Dark red/pink `hsl(350 95% 45%)`
- Oracle: Dark gold `hsl(43 74% 40%)`
- Admin: Dark gray `hsl(0 0% 10%)`

### B. Typography

**Font Family:**
Use monospace fonts exclusively via CDN:
- Primary: JetBrains Mono
- Fallbacks: IBM Plex Mono, Inter Mono, system monospace

**Type Styling:**
- All rank tags: UPPERCASE, ASCII-style
- Master rank: small-caps
- Slayer rank: letter-spacing of 1px
- Copy tone: short, factual, no emojis

### C. Layout System

**Spacing:**
- Use Tailwind spacing units consistently: p-2, p-4, p-6, p-8 for standard spacing
- Maintain generous whitespace in terminal aesthetic
- Text-first design with minimal visual clutter

**Component Structure:**
- No rounded corners (sharp, terminal aesthetic)
- No gradients or shadows
- No decorative elements
- ASCII-style borders where needed

### D. Component Library

**Buttons:**
- Style: `[ AGREE ]` `[ DISAGREE ]` with square brackets
- Monospace, uppercase text
- White on black with simple hover states
- No rounded corners

**Rank Tags:**
- Format: `[RANK_NAME]` in uppercase
- Always left-aligned with username
- Color-coded as specified above

**Chat Messages:**
- Left-aligned only (no bubbles, no avatars)
- Format: `[RANK] username: message text`
- System messages: `[SYSTEM] message text`
- Text-only, monospace

**Cards/Containers:**
- Sharp corners (rounded-none)
- Simple border styling
- Black background with white/gray text
- Minimal padding

**Headers:**
- Centered logo: `PuntersForecast`
- Hamburger menu icon: `[≡]`
- Monospace, clean layout

**Community Stats Display:**
- After pick: `Community: Agree 68% • Disagree 32% (n=542)`
- Show percentages only when n ≥ 25, otherwise show counts
- Monospace alignment

**Leaderboard Tables:**
- Fixed-width monospace columns
- Format: `#   Rank          Username         Stars   Acc   Achievements`
- Achievement tags inline: `[GOLDx5] [STREAK10]`

**Status Indicators:**
- Match status: LIVE/PROVISIONAL/FINAL in uppercase
- Gold indicator: `[ GOLD ] bonus active today.`
- Lock status: `Your prediction is locked.`

### E. Animations
None. Static, terminal-style interface with instant state changes only.

## Images
No hero images. No decorative images. Text-first, terminal aesthetic throughout. Profile avatars optional only on profile pages (not in messages or chat).

## Special Considerations

**Chat Interface:**
- Drawer/panel style
- Header: `Team @ Team — Group Chat · Live`
- No avatars, no message bubbles
- All messages left-aligned
- Input: `[ Type your message...   Send ]`

**Notifications:**
- Simple text feed
- Format: `[2m ago] Your prediction for Celtics @ Lakers has started.`
- Monospace, chronological list

**Accessibility:**
- High contrast (white on black) throughout
- No color-only indicators (use text labels)
- Keyboard navigation support
- Screen reader friendly with semantic HTML