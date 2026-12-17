---
name: django
paths:
  - '**/models.py'
  - '**/models/**/*.py'
  - '**/views.py'
  - '**/views/**/*.py'
  - '**/viewsets.py'
  - '**/serializers.py'
  - '**/forms.py'
  - '**/signals.py'
  - '**/tasks.py'
  - '**/admin.py'
  - '**/urls.py'
---
# Review guide: Django

## N+1 queries (Important)

A query for each row is slow with real data. A test with one row does not show it.

Look for a loop over a queryset, or a serializer field, that reads a related object with no
`select_related` or `prefetch_related`.

Flag:
- A list endpoint, service or task that the change adds or edits, with no test that its
  query count is the same for few rows and for many rows.

Do not flag:
- A path only because it has no exact query count.

## Object access by id (Important)

An id from the user is not permission. A lookup by id with no filter for the user gives one
user the data of a different user.

Look for `get_object_or_404(Model, pk=...)` and `Model.objects.get(id=...)` on an id from the
URL, the body or a task argument.

Flag:
- An endpoint, a task or a serializer field that accepts an id from the user, with no test
  that a user with no access is refused.

Do not flag:
- A view that uses a base queryset that is filtered for the user, when the base has that test.

## Serializer and form fields (Important)

A field that is writable by accident lets the user set a value that the server must own.

Flag:
- In a serializer or a form: `fields = '__all__'`, or `exclude` in place of an explicit list.
- A new writable field that the user must not control: an owner, a tenant, a role, a price,
  a status.

## Model changes (Important)

Flag:
- A change to a model field with no migration in the same change.
- A new `ForeignKey` where `on_delete` deletes data that must stay.

## Signals (Important)

A signal handler runs where the reader of the code does not see it. A handler on `post_save`
runs for each save of the model in the system. The save of this change is only one of them.

Flag:
- A new handler, unless the change says why a direct call does not work.
- A change to a handler, with no check of the other code that saves the same model.

## Tasks and queues (Important)

Flag:
- A task that is enqueued in a loop over rows.
- A task that is enqueued in a transaction and not in `transaction.on_commit`.
- A task that gives a wrong result when it runs two times.

## Tests

Flag:
- New behaviour that no test uses (Important).
- Behaviour that is tested only through mocks (Important).
- Test style (Nit).

## Ethos (Nit)

- Use the ORM, the auth, the forms and the admin of Django before custom code.
- Put the logic on the model, the manager or the queryset. The view only calls it.
- Prefer explicit code. A reader must find the behaviour from the call.
