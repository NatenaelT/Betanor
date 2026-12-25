import { redirect } from "next/navigation";

export default function NorenPage() {
  redirect("/workspace/chats?view=internal&kind=all");
}
