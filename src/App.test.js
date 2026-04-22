import { render, screen } from '@testing-library/react';
import App from './App';

test('renders Casdoor login entry', () => {
  render(<App />);
  const buttonElement = screen.getByText(/login with casdoor/i);
  expect(buttonElement).toBeInTheDocument();
});
