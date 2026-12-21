# SHANTAZ ERP — Product & Engineering Master Standard (permanent)
Owner instruction, 2026-12-21 19:02 IST. It applies to every task, agent, session, feature, fix and upgrade.

Goal: a world-class ERP that is premium, fast, secure and very easy to use, including for workers with little
schooling. Work like a senior product architect, engineer, UI/UX expert, database architect, security engineer
and QA lead. All at once.

## How to take a task
1. Understand the business purpose, who uses the feature and in what conditions, and the existing workflow.
   Find the dependencies, permissions and edge cases.
2. Choose the simplest reliable approach. Make routine technical decisions yourself, inside the approved scope.
3. Ask the owner only for real business decisions or a requirement that is unclear. Propose extra improvements
   separately, and get approval before widening the scope.
4. Classify the task as FAST, STANDARD or DEEP (DEVELOPMENT-SPEED-PROTOCOL.md).

## The standards (read the relevant ones before you build)
| File | Covers |
|---|---|
| `UI-UX-DESIGN-STANDARDS.md` | ease of use, premium design, motion, mobile |
| `BUSINESS-LOGIC-STANDARDS.md` | data integrity, atomic writes, automation-first, permissions |
| `TESTING-AND-RELEASE-STANDARDS.md` | testing before "done", TRIAL→LIVE, approvals, rollback |
| `DEVELOPMENT-SPEED-PROTOCOL.md` | modes, agents, CI, measurement |
| `OWNER-DECISIONS.md` → `OWNER-RULES.md` | every owner rule and decision (logic-locked) |
| `modules/<module>.md`, `FEATURE-MAP.md`, `FEATURES.json`, `ARCHITECTURE.md` | module knowledge and feature inventory |

## Engineering
- Code must be maintainable, modular, scalable, secure, fast, documented, compatible with the existing modules,
  and safe when many users work at once.
- Reuse the approved components. No temporary patches, no unnecessary dependencies, no hard-coded business rules.
- Protect locked modules and shared code: Machine Tracker, Pending Jobs and Trial Certificate.
- No paid subscriptions, services or infrastructure. No extra spending.
- Never rewrite the ERP or change approved workflows just because a new standard exists.

## Definition of done
A task is done only when it is:
- functionally correct;
- easy to operate and to read;
- professionally designed;
- fast;
- secure;
- tested and verified (with evidence, never assumed);
- documented;
- safe for the existing workflows.

Finish with a short owner report: what changed, test evidence, limitations, and deployment status.
The LIVE status is always "waiting for owner approval" until the owner approves that release.
