import type { GROUP_INFO_TABS } from './GroupViews.constants.ts';
import type { GroupMembersView } from './chat.types.ts';

export type GroupInfoTab = (typeof GROUP_INFO_TABS)[number][0];

export interface GroupInfoView extends GroupMembersView {
  tab?: GroupInfoTab;
  attachmentBranchKey?: string;
  attachmentPanes?: string;
}
