"""Interactive planet simulator using Pygame.

Features:
- Click and drag on empty space to create a circular body; release to set radius.
- Click on a circle (quick click) to edit its mass via a small text input.
- Click and drag on a circle to move it.
- Bodies move under mutual Newtonian gravity (N-body).
- Elastic collision handling between circles (conserves momentum with restitution).
- Controls:
  - Space: pause/resume
  - C: clear all bodies
  - T: toggle trails
  - + / - : increase / decrease gravity scale
  - G: reset gravity scale to default
  - Esc: cancel text entry or quit when not editing

Run:
    python -m src.planet_simulator

Notes:
- Requires pygame (pip install pygame)
- The simulation uses a gravity scale to make effects visible; adjust with + and -.
"""
from __future__ import annotations

import math
import sys
from typing import List, Optional, Tuple

import pygame

# Simulation constants
G_CONST = 6.67430e-11  # SI gravitational constant
GRAVITY_SCALE_DEFAULT = 8e7  # scale factor to make gravity visible in simulation
SOFTENING = 1e3  # softening length in meters to avoid singularities
DENSITY_DEFAULT = 5510.0  # kg/m^3 (approx Earth avg) used to convert radius->mass
RESTITUTION = 0.9  # collision restitution coefficient (elasticity)
MAX_TRAIL_LENGTH = 200

# Display
WIDTH, HEIGHT = 1200, 800
BG_COLOR = (12, 12, 20)
HUD_COLOR = (200, 200, 200)
PREVIEW_COLOR = (100, 255, 100, 120)

pygame.init()
FONT = pygame.font.Font(None, 20)
BIG_FONT = pygame.font.Font(None, 28)


class Body:
    def __init__(self, pos: pygame.Vector2, radius: float, mass: Optional[float] = None,
                 color: Tuple[int, int, int] = (120, 180, 240)) -> None:
        self.pos = pygame.Vector2(pos)
        self.vel = pygame.Vector2(0, 0)
        self.radius = float(radius)
        # mass can be provided or computed from density and area (2D -> mass ~ density*area)
        if mass is None:
            self.mass = DENSITY_DEFAULT * math.pi * (self.radius ** 2)
        else:
            self.mass = float(mass)
            # update radius to match mass (inverse of mass formula)
            self.radius = math.sqrt(self.mass / (DENSITY_DEFAULT * math.pi))
        self.color = color
        self.trail: List[Tuple[float, float]] = []

    def draw(self, surf: pygame.Surface, show_info: bool = True) -> None:
        pygame.draw.circle(surf, self.color, (int(self.pos.x), int(self.pos.y)), int(max(1, self.radius)), 0)
        # outline
        pygame.draw.circle(surf, (255, 255, 255), (int(self.pos.x), int(self.pos.y)), int(max(1, self.radius)), 1)
        if show_info:
            mass_text = f"m={self.mass:.2e} kg"
            txt = FONT.render(mass_text, True, HUD_COLOR)
            surf.blit(txt, (self.pos.x + self.radius + 6, self.pos.y - 8))

    def add_trail(self) -> None:
        self.trail.append((self.pos.x, self.pos.y))
        if len(self.trail) > MAX_TRAIL_LENGTH:
            self.trail.pop(0)

    def draw_trail(self, surf: pygame.Surface) -> None:
        if len(self.trail) > 1:
            points = [(int(x), int(y)) for x, y in self.trail]
            pygame.draw.lines(surf, (100, 255, 200), False, points, 2)


class Simulator:
    def __init__(self) -> None:
        self.screen = pygame.display.set_mode((WIDTH, HEIGHT))
        pygame.display.set_caption("Planet Simulator")
        self.clock = pygame.time.Clock()
        self.bodies: List[Body] = []
        self.running = True
        self.paused = False
        self.gravity_scale = GRAVITY_SCALE_DEFAULT
        self.show_trails = True

        # input / interaction state
        self.creating = False
        self.create_start: Optional[pygame.Vector2] = None
        self.create_preview_radius = 0.0
        self.dragging_body: Optional[Body] = None
        self.drag_offset = pygame.Vector2(0, 0)
        self.selected_body: Optional[Body] = None
        self.editing_mass = False
        self.mass_input = ""

    def add_body(self, body: Body) -> None:
        self.bodies.append(body)

    def clear(self) -> None:
        self.bodies.clear()

    def world_to_screen(self, v: pygame.Vector2) -> pygame.Vector2:
        # currently 1:1 mapping; could add zoom/pan here
        return v

    def screen_to_world(self, v: Tuple[int, int]) -> pygame.Vector2:
        return pygame.Vector2(v)

    def find_body_at(self, pos: Tuple[int, int]) -> Optional[Body]:
        p = pygame.Vector2(pos)
        for body in reversed(self.bodies):  # top-most first
            if (body.pos - p).length_squared() <= (body.radius ** 2):
                return body
        return None

    def handle_events(self) -> None:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                self.running = False

            elif event.type == pygame.KEYDOWN:
                if self.editing_mass:
                    if event.key == pygame.K_RETURN:
                        self.finish_mass_edit()
                    elif event.key == pygame.K_ESCAPE:
                        self.cancel_mass_edit()
                    elif event.key == pygame.K_BACKSPACE:
                        self.mass_input = self.mass_input[:-1]
                    else:
                        # allow digits, dot, e, sign
                        ch = event.unicode
                        if ch and (ch.isdigit() or ch in ".eE+-"):
                            self.mass_input += ch
                else:
                    if event.key == pygame.K_SPACE:
                        self.paused = not self.paused
                    elif event.key == pygame.K_c:
                        self.clear()
                    elif event.key == pygame.K_t:
                        self.show_trails = not self.show_trails
                    elif event.key == pygame.K_PLUS or event.key == pygame.K_EQUALS:
                        self.gravity_scale *= 1.3
                    elif event.key == pygame.K_MINUS or event.key == pygame.K_UNDERSCORE:
                        self.gravity_scale /= 1.3
                    elif event.key == pygame.K_g:
                        self.gravity_scale = GRAVITY_SCALE_DEFAULT
                    elif event.key == pygame.K_ESCAPE:
                        # exit only when not editing
                        self.running = False

            elif event.type == pygame.MOUSEBUTTONDOWN:
                if event.button == 1:  # left
                    pos = event.pos
                    body = self.find_body_at(pos)
                    if body is not None:
                        # start possible drag on body
                        self.dragging_body = body
                        self.drag_offset = body.pos - pygame.Vector2(pos)
                        self.selected_body = body
                        # record start pos for short-click detection
                        self._mouse_down_pos = pygame.Vector2(pos)
                    else:
                        # start creating
                        self.creating = True
                        self.create_start = pygame.Vector2(pos)
                        self.create_preview_radius = 0.0

                elif event.button == 3:  # right click -> deselect
                    self.selected_body = None

            elif event.type == pygame.MOUSEBUTTONUP:
                if event.button == 1:
                    pos = pygame.Vector2(event.pos)
                    if self.creating and self.create_start is not None:
                        r = (pos - self.create_start).length()
                        if r >= 3.0:
                            new_body = Body(pos=self.create_start, radius=r)
                            self.add_body(new_body)
                        # reset create
                        self.creating = False
                        self.create_start = None
                        self.create_preview_radius = 0.0
                    elif self.dragging_body is not None:
                        # determine whether this was a click (small movement) -> edit mass
                        if hasattr(self, "_mouse_down_pos") and (pos - self._mouse_down_pos).length() < 6:
                            # open mass edit for this body
                            self.start_mass_edit(self.dragging_body)
                        # end dragging
                        self.dragging_body = None

            elif event.type == pygame.MOUSEMOTION:
                if self.creating and self.create_start is not None:
                    self.create_preview_radius = (pygame.Vector2(event.pos) - self.create_start).length()
                if self.dragging_body is not None:
                    # move body with mouse
                    mouse = pygame.Vector2(event.pos)
                    self.dragging_body.pos = mouse + self.drag_offset

    def start_mass_edit(self, body: Body) -> None:
        self.selected_body = body
        self.editing_mass = True
        # prefill with current mass in scientific notation
        self.mass_input = f"{body.mass:.6e}"

    def finish_mass_edit(self) -> None:
        if not self.editing_mass or self.selected_body is None:
            return
        try:
            val = float(self.mass_input)
            if val > 0:
                # set new mass and update radius to match density->mass relation
                self.selected_body.mass = val
                self.selected_body.radius = math.sqrt(self.selected_body.mass / (DENSITY_DEFAULT * math.pi))
        except Exception:
            pass
        finally:
            self.editing_mass = False
            self.mass_input = ""

    def cancel_mass_edit(self) -> None:
        self.editing_mass = False
        self.mass_input = ""

    def compute_gravity_accelerations(self) -> List[pygame.Vector2]:
        n = len(self.bodies)
        accs = [pygame.Vector2(0, 0) for _ in range(n)]
        if n <= 1:
            return accs
        for i in range(n):
            bi = self.bodies[i]
            for j in range(i + 1, n):
                bj = self.bodies[j]
                r_vec = bj.pos - bi.pos
                r2 = r_vec.length_squared() + (SOFTENING ** 2)
                r = math.sqrt(r2)
                # gravitational force magnitude
                # scaled gravity = G_CONST * gravity_scale
                force_mag = (G_CONST * self.gravity_scale) * (bi.mass * bj.mass) / r2
                if r > 0:
                    dir_vec = r_vec / r
                else:
                    dir_vec = pygame.Vector2(0, 0)
                # acceleration contributions
                ai = dir_vec * (force_mag / bi.mass)
                aj = -dir_vec * (force_mag / bj.mass)
                accs[i] += ai
                accs[j] += aj
        return accs

    def resolve_collisions(self) -> None:
        # simple pairwise collision resolution (elastic)
        n = len(self.bodies)
        for i in range(n):
            for j in range(i + 1, n):
                a = self.bodies[i]
                b = self.bodies[j]
                offset = b.pos - a.pos
                dist = offset.length()
                min_dist = a.radius + b.radius
                if dist == 0:
                    # jitter a bit
                    offset = pygame.Vector2(1e-3, 0)
                    dist = 1e-3
                if dist < min_dist:
                    # push them apart
                    overlap = 0.5 * (min_dist - dist + 1e-6)
                    norm = offset / dist
                    a.pos -= norm * overlap
                    b.pos += norm * overlap
                    # relative velocity along normal
                    rel_vel = a.vel - b.vel
                    vel_along_norm = rel_vel.dot(norm)
                    if vel_along_norm > 0:
                        continue  # moving away after positional correction
                    # impulse scalar
                    inv_mass_sum = (1 / a.mass) + (1 / b.mass)
                    j = -(1 + RESTITUTION) * vel_along_norm / inv_mass_sum
                    impulse = norm * j
                    a.vel += impulse / a.mass
                    b.vel -= impulse / b.mass

    def step(self, dt: float) -> None:
        if self.paused:
            return
        # compute accelerations
        accs = self.compute_gravity_accelerations()
        # integrate (semi-implicit Euler)
        for body, acc in zip(self.bodies, accs):
            body.vel += acc * dt
            body.pos += body.vel * dt
            if self.show_trails:
                body.add_trail()
        # collisions
        self.resolve_collisions()

    def draw_hud(self) -> None:
        lines = [
            f"Space: pause/resume    C: clear    T: toggle trails    +/-: gravity scale    G: reset gravity",
            f"Gravity scale: {self.gravity_scale:.3e}    Bodies: {len(self.bodies)}    Trails: {'on' if self.show_trails else 'off'}",
            "Click+drag empty space: create circle. Click on circle: edit mass. Drag circle: move it.",
        ]
        y = 8
        for line in lines:
            surf = FONT.render(line, True, HUD_COLOR)
            self.screen.blit(surf, (8, y))
            y += 20

        if self.selected_body is not None:
            sel = self.selected_body
            txt = BIG_FONT.render(f"Selected mass: {sel.mass:.6e} kg  radius: {sel.radius:.1f}px", True, (255, 220, 120))
            self.screen.blit(txt, (8, HEIGHT - 36))

    def draw(self) -> None:
        self.screen.fill(BG_COLOR)
        # trails first
        if self.show_trails:
            for body in self.bodies:
                body.draw_trail(self.screen)
        # bodies
        for body in self.bodies:
            body.draw(self.screen, show_info=True)
        # creation preview
        if self.creating and self.create_start is not None:
            s = pygame.Surface((WIDTH, HEIGHT), pygame.SRCALPHA)
            pygame.draw.circle(s, PREVIEW_COLOR, (int(self.create_start.x), int(self.create_start.y)), int(self.create_preview_radius), 2)
            self.screen.blit(s, (0, 0))
        # editing mass overlay
        if self.editing_mass and self.selected_body is not None:
            # draw input box
            box_w, box_h = 380, 36
            box_x, box_y = WIDTH // 2 - box_w // 2, HEIGHT - 60
            pygame.draw.rect(self.screen, (30, 30, 40), (box_x - 2, box_y - 2, box_w + 4, box_h + 4))
            pygame.draw.rect(self.screen, (60, 60, 70), (box_x, box_y, box_w, box_h))
            prompt = FONT.render("Enter new mass (kg):", True, HUD_COLOR)
            self.screen.blit(prompt, (box_x + 8, box_y + 6))
            input_txt = FONT.render(self.mass_input, True, (255, 255, 255))
            self.screen.blit(input_txt, (box_x + 180, box_y + 6))

        # draw HUD
        self.draw_hud()
        pygame.display.flip()

    def run(self) -> None:
        prev_time = pygame.time.get_ticks()
        while self.running:
            self.handle_events()
            # compute dt in seconds
            dt_ms = self.clock.tick(60)
            dt = dt_ms / 1000.0
            if dt <= 0:
                dt = 1 / 60.0
            self.step(dt)
            self.draw()
        pygame.quit()


def main() -> None:
    sim = Simulator()
    # add a couple of demo bodies
    center = Body(pygame.Vector2(WIDTH // 2 - 100, HEIGHT // 2), radius=26)
    center.mass = 5.972e24 * 1e-6  # scaled mass for demo
    center.radius = 26
    sim.add_body(center)

    b2 = Body(pygame.Vector2(WIDTH // 2 + 160, HEIGHT // 2), radius=12)
    b2.mass = 7.348e22 * 1e-6
    b2.vel = pygame.Vector2(0, -120.0)
    sim.add_body(b2)

    sim.run()


if __name__ == "__main__":
    main()
