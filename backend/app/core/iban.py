"""IBAN normalisation and validation for the club's bank account (GiroCode, R58)."""

# IBAN length per EEA country. A GiroCode (EPC069-12, version 002) may leave out the BIC only
# inside the EEA, so accounts from elsewhere could not be paid by scanning it.
_EEA_IBAN_LENGTHS = {
    "AT": 20, "BE": 16, "BG": 22, "CY": 28, "CZ": 24, "DE": 22, "DK": 18, "EE": 20, "ES": 24, "FI": 18,
    "FR": 27, "GR": 27, "HR": 21, "HU": 28, "IE": 22, "IS": 26, "IT": 27, "LI": 21, "LT": 20, "LU": 20,
    "LV": 21, "MT": 31, "NL": 18, "NO": 15, "PL": 28, "PT": 25, "RO": 24, "SE": 24, "SI": 19, "SK": 24,
}


def normalize_iban(value: str) -> str:
    """Drop the grouping spaces people type or paste and upper-case the rest."""
    return "".join(value.split()).upper()


def is_valid_iban(iban: str) -> bool:
    """Check country, length and check digits (ISO 13616, mod 97) of a normalised IBAN."""
    if not (iban.isascii() and iban.isalnum()) or len(iban) != _EEA_IBAN_LENGTHS.get(iban[:2]):
        return False
    if not iban[2:4].isdigit():
        return False
    return int("".join(str(int(c, 36)) for c in iban[4:] + iban[:4])) % 97 == 1
