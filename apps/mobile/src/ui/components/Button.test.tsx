import { fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { renderWithProviders } from '../../../test/render';
import { Button } from './Button';

describe('Button', () => {
  it('is a labelled button that calls onPress with a haptic tap', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button label="Add to bag" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Add to bag' });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalled();
  });

  it('ignores presses while loading and says it is busy', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button label="Place order" onPress={onPress} loading />);
    const button = screen.getByRole('button', { name: 'Place order' });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('can be disabled', async () => {
    const onPress = jest.fn();
    await renderWithProviders(
      <Button label="Continue" variant="secondary" onPress={onPress} disabled />,
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  it('renders in dark mode', async () => {
    await renderWithProviders(<Button label="Remove" variant="destructive" />, { scheme: 'dark' });
    expect(screen.getByText('Remove')).toBeOnTheScreen();
  });
});
