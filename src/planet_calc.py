"""planet_calc - simple planetary calculation utilities.

Provides functions to compute surface gravity, escape velocity, and orbital period
using SI units.

Functions
- surface_gravity(mass_kg, radius_m) -> float
- escape_velocity(mass_kg, radius_m) -> float
- orbital_period(semi_major_axis_m, central_mass_kg) -> float

Examples
>>> from planet_calc import surface_gravity, escape_velocity, orbital_period
>>> G = 6.67430e-11
>>> # Earth: mass ~5.972e24 kg, radius ~6.371e6 m
>>> surface_gravity(5.972e24, 6.371e6)
9.8196...  # ~9.81 m/s^2
>>> escape_velocity(5.972e24, 6.371e6)
11186.0...  # ~11.2 km/s
>>> # orbital period of a satellite 7000 km from Earth's center around Earth
>>> orbital_period(7.0e6, 5.972e24)
~5800  # seconds (~96 minutes)
"""
from __future__ import annotations

import math

# Gravitational constant (m^3 kg^-1 s^-2)
G: float = 6.67430e-11


def surface_gravity(mass_kg: float, radius_m: float) -> float:
    """Return the surface gravity (m/s^2) for a spherical body.

    Parameters
    - mass_kg: mass in kilograms
    - radius_m: radius in meters

    Raises
    - ValueError: if mass_kg or radius_m are non-positive.
    """
    if mass_kg <= 0:
        raise ValueError("mass_kg must be positive")
    if radius_m <= 0:
        raise ValueError("radius_m must be positive")

    return G * mass_kg / (radius_m ** 2)


def escape_velocity(mass_kg: float, radius_m: float) -> float:
    """Return the escape velocity in meters per second from the surface of the body.

    v_escape = sqrt(2 * G * M / R)
    """
    if mass_kg <= 0:
        raise ValueError("mass_kg must be positive")
    if radius_m <= 0:
        raise ValueError("radius_m must be positive")

    return math.sqrt(2 * G * mass_kg / radius_m)


def orbital_period(semi_major_axis_m: float, central_mass_kg: float) -> float:
    """Return the orbital period in seconds for a small body orbiting a central mass.

    Uses Kepler's third law for a two-body system where the orbiting body's mass is
    negligible compared to the central mass:

        T = 2*pi * sqrt(a^3 / (G*M))

    Parameters
    - semi_major_axis_m: semi-major axis (meters)
    - central_mass_kg: mass of central body (kilograms)

    Raises
    - ValueError: if inputs are non-positive.
    """
    if semi_major_axis_m <= 0:
        raise ValueError("semi_major_axis_m must be positive")
    if central_mass_kg <= 0:
        raise ValueError("central_mass_kg must be positive")

    return 2 * math.pi * math.sqrt((semi_major_axis_m ** 3) / (G * central_mass_kg))


# Small convenience constants for Earth
EARTH_MASS_KG = 5.972_19e24
EARTH_RADIUS_M = 6_371_000.0


if __name__ == "__main__":
    # Simple demo when executed directly
    import argparse

    parser = argparse.ArgumentParser(description="Planetary calculation utilities demo")
    parser.add_argument("--escape", action="store_true", help="Print Earth's escape velocity")
    parser.add_argument("--gravity", action="store_true", help="Print Earth's surface gravity")
    parser.add_argument("--orbit", metavar="ALT_M", type=float, help="Print orbital period for altitude (m) above Earth's surface")
    args = parser.parse_args()

    if args.gravity:
        g = surface_gravity(EARTH_MASS_KG, EARTH_RADIUS_M)
        print(f"Earth surface gravity: {g:.6f} m/s^2")

    if args.escape:
        v = escape_velocity(EARTH_MASS_KG, EARTH_RADIUS_M)
        print(f"Earth escape velocity: {v:.3f} m/s")

    if args.orbit is not None:
        a = EARTH_RADIUS_M + args.orbit
        T = orbital_period(a, EARTH_MASS_KG)
        print(f"Orbital period at altitude {args.orbit:.0f} m: {T:.0f} s ({T/60:.1f} min)")

    if not (args.gravity or args.escape or args.orbit is not None):
        parser.print_help()
