import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/admin_providers.dart';
import '../common.dart';

class CreateBusinessScreen extends ConsumerStatefulWidget {
  const CreateBusinessScreen({super.key});

  @override
  ConsumerState<CreateBusinessScreen> createState() => _CreateBusinessScreenState();
}

class _CreateBusinessScreenState extends ConsumerState<CreateBusinessScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _code = TextEditingController();
  final _ownerName = TextEditingController();
  final _ownerEmail = TextEditingController();
  final _ownerPassword = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_name, _code, _ownerName, _ownerEmail, _ownerPassword]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    final result = await ref.read(adminApiProvider).createBusiness(
          code: _code.text.trim().toLowerCase(),
          name: _name.text.trim(),
          ownerName: _ownerName.text.trim(),
          ownerEmail: _ownerEmail.text.trim(),
          ownerPassword: _ownerPassword.text,
        );
    if (!mounted) return;
    setState(() => _busy = false);
    switch (result) {
      case Ok(:final value):
        ref.invalidate(businessesProvider);
        Navigator.of(context).pop();
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${value.name} added')));
      case Err(:final failure):
        handleFailure(ref, failure);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(failure.message)));
    }
  }

  String? _required(String? v) => (v == null || v.trim().isEmpty) ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Add business')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Business', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _name,
                    decoration: const InputDecoration(labelText: 'Business name'),
                    validator: _required,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _code,
                    decoration: const InputDecoration(
                      labelText: 'Business code',
                      helperText: 'Used at sign-in. Lowercase letters, digits and hyphens.',
                    ),
                    validator: (v) {
                      if (_required(v) != null) return 'Required';
                      return RegExp(r'^[a-z0-9-]{2,40}$').hasMatch(v!.trim().toLowerCase())
                          ? null
                          : '2 to 40 characters: a-z, 0-9, hyphen';
                    },
                  ),
                  const SizedBox(height: 24),
                  Text('Owner account', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _ownerName,
                    decoration: const InputDecoration(labelText: 'Owner name'),
                    validator: _required,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _ownerEmail,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(labelText: 'Owner e-mail'),
                    validator: (v) => (v == null || !v.contains('@')) ? 'Enter a valid e-mail' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _ownerPassword,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Temporary password',
                      helperText: 'At least 10 characters. Share it with the owner securely.',
                    ),
                    validator: (v) => (v == null || v.length < 10) ? 'At least 10 characters' : null,
                  ),
                  const SizedBox(height: 24),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: _busy
                        ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Text('Create business'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
