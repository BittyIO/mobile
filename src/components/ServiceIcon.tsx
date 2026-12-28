import React from 'react';
import {StyleSheet, View} from 'react-native';
import {TabIcon, type TabName} from '@/components/TabIcon';

/** Bridge, Earn and Trade in a settings row: the marks they wear everywhere else, in the rows' tinted square. */
export function ServiceIcon({name, tint}: {name: TabName; tint: string}) {
  return (
    <View style={[iconStyles.box, {backgroundColor: tint}]}>
      <TabIcon name={name} color="#fff" size={18} />
    </View>
  );
}
const iconStyles = StyleSheet.create({box: {width: 29, height: 29, borderRadius: 29 * 0.24, alignItems: 'center', justifyContent: 'center'}});
