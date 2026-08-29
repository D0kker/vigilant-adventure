import { alpha, createTheme } from '@mui/material/styles';

export const materialTheme = createTheme({
  cssVariables: true,
  palette: {
    mode: 'dark',
    primary: { main: '#8ab4f8' },
    secondary: { main: '#78d9c4' },
    success: { main: '#6dd58c' },
    warning: { main: '#f9c74f' },
    error: { main: '#ff8a80' },
    background: { default: '#0b111b', paper: '#121a26' },
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily: 'Inter, Roboto, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    h3: { fontWeight: 650, letterSpacing: '-0.035em' },
    h4: { fontWeight: 650, letterSpacing: '-0.025em' },
    h6: { fontWeight: 650 },
    button: { fontWeight: 650, textTransform: 'none' },
    overline: { fontWeight: 700, letterSpacing: '0.13em' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundImage: 'radial-gradient(circle at 70% -20%, rgba(71, 106, 160, .22), transparent 38%)',
          backgroundAttachment: 'fixed',
        },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: ({ theme }) => ({
          backgroundImage: 'none',
          backgroundColor: alpha(theme.palette.background.default, 0.82),
          borderBottom: `1px solid ${alpha(theme.palette.primary.main, 0.16)}`,
          backdropFilter: 'blur(18px)',
        }),
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiCard: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiChip: { styleOverrides: { root: { fontWeight: 650 } } },
  },
});
