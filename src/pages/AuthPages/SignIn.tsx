import PageMeta from "../../components/common/PageMeta";
import AuthLayout from "./AuthPageLayout";
import SignInForm from "../../components/auth/SignInForm";

export default function SignIn() {
  return (
    <>
      <PageMeta title="Sign In | FinEdgeAlgo" description="Sign in to your FinEdgeAlgo account." />
      <AuthLayout>
        <SignInForm />
      </AuthLayout>
    </>
  );
}
