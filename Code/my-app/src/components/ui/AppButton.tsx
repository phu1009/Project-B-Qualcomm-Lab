import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { buttonStyles } from './app-button.styles';
import { pressedLook } from './pressedLook';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface AppButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  // primary: red (main action) · secondary: outlined on white
  // dark: black · outline-light: white outline on dark screens
  variant?: 'primary' | 'secondary' | 'dark' | 'outline-light';
  size?: 'md' | 'sm';
  icon?: IconName;
  accessibilityLabel?: string;
}

const TEXT_COLOR = {
  primary: '#ffffff',
  secondary: '#111114',
  dark: '#ffffff',
  'outline-light': '#ffffff',
} as const;

export function AppButton({
  label,
  onPress,
  disabled = false,
  busy = false,
  variant = 'primary',
  size = 'md',
  icon,
  accessibilityLabel,
}: AppButtonProps) {
  const isDisabled = disabled || busy;
  const color = TEXT_COLOR[variant];

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        buttonStyles.button,
        size === 'sm' && buttonStyles.small,
        buttonStyles[variant],
        pressed && !isDisabled && pressedLook,
        isDisabled && buttonStyles.disabled,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <View style={buttonStyles.row}>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 15 : 19} color={color} /> : null}
          <Text style={[buttonStyles.text, size === 'sm' && buttonStyles.smallText, { color }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
