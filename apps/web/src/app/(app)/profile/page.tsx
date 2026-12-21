import { ProfileView } from "./ProfileView";

// Server actions on this page can take a few seconds. Without this a serverless host stops the action at 10 s.
export const maxDuration = 60;

export default function ProfilePage() {
  return <ProfileView />;
}
