import PageMeta from "../../components/common/PageMeta";
import AuthLayout from "./AuthPageLayout";
import SignInForm from "../../components/auth/SignInForm";

export default function SignIn() {
  return (
    <>
      <PageMeta title="Sign In | Nexora" description="Sign in to your Nexora account." />
      <AuthLayout>
        <SignInForm />
      </AuthLayout>
    </>
  );
}
