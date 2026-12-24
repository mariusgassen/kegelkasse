"""Unit tests for core/iban.py."""
import pytest

from core.iban import is_valid_iban, normalize_iban


def test_normalize_drops_spaces_and_upper_cases():
    assert normalize_iban(" de89 3704\u00a00044 0532 0130 00\n") == "DE89370400440532013000"


@pytest.mark.parametrize("iban", [
    "DE89370400440532013000", "AT611904300234573201", "NL91ABNA0417164300", "FR1420041010050500013M02606",
])
def test_accepts_valid_ibans(iban):
    assert is_valid_iban(iban)


@pytest.mark.parametrize("iban", [
    "",
    "DE",
    "DE88370400440532013000",  # check digits
    "DE98370400440532013000",  # swapped digits
    "DE8937040044053201300",  # too short
    "DEXX370400440532013000",
    "DE89370400440532O13000",  # letter O
    "DE8937040044053201300\u0660",  # not an ASCII digit
    "CH9300762011623852957",  # valid, but outside the EEA the GiroCode needs a BIC
    "XX89370400440532013000",
])
def test_rejects_invalid_ibans(iban):
    assert not is_valid_iban(iban)
