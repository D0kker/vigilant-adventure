import 'flag-icons/css/flag-icons.min.css';

type CountryFlagProps = { countryCode: string; countryName: string; className?: string };

export function CountryFlag({ countryCode, countryName, className = '' }: CountryFlagProps) {
  const normalizedCode = countryCode.toLowerCase();
  if (!/^[a-z]{2}$/.test(normalizedCode) || normalizedCode === 'zz') {
    return <span className={`${className} country-code-flag`} role="img" aria-label="Ubicación no determinada">?</span>;
  }
  return <span className={`${className} fi fi-${normalizedCode}`} role="img" aria-label={`Bandera de ${countryName}`} />;
}
