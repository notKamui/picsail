import { useForm } from '@tanstack/react-form'
import { useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'
import * as z from 'zod'
import { AuthField } from '@/components/auth-field'
import { AuthPageLayout } from '@/components/auth-page-layout'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldError, FieldGroup } from '@/components/ui/field'
import { eyebrow, title } from '@/components/ui/typography'
import { authClient } from '@/lib/auth-client'
import { safeAuthRedirect } from '@/lib/auth-redirect'
import { currentUserQueryOptions } from '@/lib/session-query'
import { tryAsync } from '@/lib/try'

const DevLoginPicker = import.meta.env.PICSAIL_DEV
  ? lazy(() => import('@/components/dev-login-picker.dev'))
  : null

const signInSchema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
})

export const Route = createFileRoute('/_guest/sign-in/')({
  validateSearch: z.object({
    redirect: z.unknown().optional(),
  }),
  head: () => ({ meta: [{ title: 'Sign in · Picsail' }] }),
  component: SignInPage,
})

function SignInPage() {
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { redirect } = Route.useSearch()
  const returnTo = safeAuthRedirect(redirect)
  const [authError, setAuthError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: {
      email: '',
      password: '',
    },
    validators: {
      onSubmit: signInSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const [requestError, result] = await tryAsync(authClient.signIn.email(value))
      if (requestError) {
        setAuthError('Could not sign in. Please try again.')
        return
      }
      if (result.error) {
        setAuthError(result.error.message ?? 'Could not sign in')
        return
      }
      await queryClient.invalidateQueries({ queryKey: currentUserQueryOptions().queryKey })
      await navigate({ href: returnTo })
      await router.invalidate()
    },
  })

  return (
    <AuthPageLayout>
      <Card className="w-full max-w-md shadow-sm">
        <CardHeader>
          <p className={eyebrow()}>Picsail</p>
          <CardTitle>
            <h2 className={title({ h: 2 })}>Sign in</h2>
          </CardTitle>
          <CardDescription>Use the email and password for your account.</CardDescription>
        </CardHeader>
        <CardContent className="[&_input]:h-11 md:[&_input]:h-10">
          <form
            id="sign-in-form"
            method="post"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              void form.handleSubmit()
            }}
          >
            <FieldGroup>
              <form.Field name="email">
                {(field) => (
                  <AuthField field={field} label="Email" type="email" autoComplete="email" />
                )}
              </form.Field>
              <form.Field name="password">
                {(field) => (
                  <AuthField
                    field={field}
                    label="Password"
                    type="password"
                    autoComplete="current-password"
                  />
                )}
              </form.Field>
              {authError ? (
                <Field data-invalid>
                  <FieldError>{authError}</FieldError>
                </Field>
              ) : null}
            </FieldGroup>
          </form>
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <Button
                type="submit"
                form="sign-in-form"
                className="h-11 w-full md:h-10"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            )}
          </form.Subscribe>
          {DevLoginPicker ? (
            <Suspense fallback={null}>
              <DevLoginPicker
                onLogin={async () => {
                  await queryClient.invalidateQueries({
                    queryKey: currentUserQueryOptions().queryKey,
                  })
                  await navigate({ href: returnTo })
                }}
              />
            </Suspense>
          ) : null}
          <Button variant="link" asChild className="h-11 w-full justify-center px-0 md:h-10">
            <Link to="/sign-up" search={{ redirect: returnTo }}>
              Need an account? Create one
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </AuthPageLayout>
  )
}
