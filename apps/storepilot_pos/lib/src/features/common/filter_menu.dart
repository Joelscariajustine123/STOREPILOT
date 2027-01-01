import 'package:material_ui/material_ui.dart';

/// A dropdown that filters a list by one value. A null value means "show all".
class FilterMenu extends StatelessWidget {
  const FilterMenu({
    super.key,
    required this.label,
    required this.allLabel,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final String label;
  final String allLabel;
  final String? value;
  final List<String> options;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    final selected = value != null && options.contains(value) ? value : null;
    return SizedBox(
      width: 220,
      child: DropdownButtonFormField<String?>(
        initialValue: selected,
        decoration: InputDecoration(labelText: label),
        items: [
          DropdownMenuItem<String?>(value: null, child: Text(allLabel)),
          for (final option in options) DropdownMenuItem<String?>(value: option, child: Text(option)),
        ],
        onChanged: onChanged,
      ),
    );
  }
}
