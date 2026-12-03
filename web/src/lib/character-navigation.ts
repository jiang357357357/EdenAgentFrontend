export type CharacterConfigurationView = 'basic' | 'complete' | 'visual'
export interface ConfigurationNavigation {
  view: CharacterConfigurationView | 'model'
  revision: number
}
