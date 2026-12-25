"""The four real disruptions. closed = tracks between the stations where trains turn back."""
KJ = lambda a, b: [(f"KJ{i:02d}", f"KJ{i+1:02d}") for i in range(a, b)]
SCENARIOS = {
    "A": ("2026-11-26 Subang Jaya - Lembah Subang", KJ(25, 28)),
    "B": ("2026-12-08 Lembah Subang - Taman Jaya", KJ(20, 25)),
    "C": ("2026-05-12 Bangsar - KL Sentral", KJ(15, 16)),
    "D": ("2026-05-28 Pudu - Chan Sow Lin - Cheras / Pandan Jaya",
          [("AG10", "AG11"), ("AG11", "AG12"), ("AG12", "AG13"), ("AG13", "AG14"), ("SP11", "SP12")]),
}
