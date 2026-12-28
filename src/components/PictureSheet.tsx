import React, {useRef} from 'react';
import {Alert} from 'react-native';
import {PickerSheet} from '@/components/AssetPicker';
import {CameraIcon, PhotoIcon, RemoveIcon} from '@/components/PictureIcons';
import {pickPicture} from '@/core/pick-picture';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/** Where a wallet's picture is to come from: the photos or the camera; or, where it `has` one, none again. Told by `onPick`, null for none. */
export function PictureSheet({visible, has, onPick, onClose}: {visible: boolean; has: boolean; onPick: (uri: string | null) => void; onClose: () => void}) {
  const {t} = useT();
  const c = useColors();
  // Opened once the sheet has left the screen, since iOS shows nothing new over one still closing.
  const picking = useRef<'library' | 'camera' | null>(null);
  const pickNow = async () => {
    const from = picking.current;
    picking.current = null;
    if (!from) return;
    try {
      const uri = await pickPicture(from);
      if (uri) onPick(uri);
    } catch (e) {
      const why = (e as Error).message;
      Alert.alert(t('mobile.phrases.picture'), t(from === 'camera' && (why === 'permission' || why === 'camera_unavailable') ? 'mobile.phrases.no_camera' : 'mobile.phrases.no_picture'));
    }
  };
  return (
    <PickerSheet
      visible={visible}
      title={t('mobile.phrases.picture')}
      items={[
        {key: 'library', label: t('mobile.phrases.choose_photo'), icon: <PhotoIcon color={c.text} size={24} />},
        {key: 'camera', label: t('mobile.phrases.take_photo'), icon: <CameraIcon color={c.text} size={24} />},
        ...(has ? [{key: 'remove', label: t('mobile.phrases.remove_photo'), icon: <RemoveIcon color={c.text} size={24} />}] : []),
      ]}
      onSelect={(key) => {
        if (key === 'remove') onPick(null);
        else picking.current = key as 'library' | 'camera';
      }}
      onClose={onClose}
      onClosed={() => void pickNow()}
    />
  );
}
